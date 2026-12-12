import { join } from 'node:path'

import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

import { DatabaseService } from '../../src/config/database/database.service'
import * as schema from '../../src/config/database/schema'
import { DailyBatchService } from '../../src/modules/batch/daily-batch.service'
import { listLinksQuerySchema } from '../../src/modules/link/dto/link.dto'
import { LinkRepository } from '../../src/modules/link/link.repository'
import { SearchRepository } from '../../src/modules/link/search/search.repository'

const url = process.env.TEST_DATABASE_URL
if (!url || !new URL(url).pathname.endsWith('_test')) {
    throw new Error(
        'TEST_DATABASE_URL에 이름이 _test로 끝나는 테스트 DB를 지정해주세요.',
    )
}
const testUrl = url
const client = postgres(testUrl, {
    max: 1,
    connection: { search_path: 'pg_temp' },
    onnotice: () => undefined,
})
const db = drizzle(client, { schema, casing: 'snake_case' })
const database = { db } as unknown as DatabaseService
const links = new LinkRepository(database)
const batch = new DailyBatchService(links)

describe('링크 만료와 삭제 이력 (PostgreSQL)', () => {
    beforeAll(async () => {
        const migrationClient = postgres(testUrl, {
            max: 1,
            onnotice: () => undefined,
        })
        try {
            await migrate(drizzle(migrationClient), {
                migrationsFolder: join(__dirname, '../../drizzle'),
            })
        } finally {
            await migrationClient.end()
        }
        // 단일 세션의 임시 테이블만 대상으로 만료 처리를 검증한다.
        for (const table of ['links', 'link_deletion_logs']) {
            await client`create temp table ${client(table)} (like public.${client(table)} including all)`
        }
        await client`set time zone 'UTC'`
    }, 30000)
    afterAll(async () => {
        await client.end()
    })

    it('이력 기록 실패 시 해당 묶음의 삭제를 롤백하고 재시도해도 저장 수를 보존한다', async () => {
        const scheduled = new Date('2024-02-02T00:00:00+09:00')
        await client`insert into links (user_id, original_url, normalized_url, created_at, deleted_at)
            select 1,'old','old','2024-01-01 23:59+09','2024-01-02 00:00+09' from generate_series(1,500)`
        await client`insert into links (user_id,original_url,normalized_url,created_at,deleted_at)
            values (2,'expired','expired','2024-01-02 11:25:30+09','2024-01-03 00:00+09'),
                   (2,'recent','recent','2024-01-02 11:25:31+09','2024-01-03 00:00:01+09'),
                   (2,'active','active','2024-01-02 11:25:32+09',null)`

        // 첫 500건이 커밋된 뒤 두 번째 묶음의 이력 기록만 실패시킨다.
        await client`alter table pg_temp.link_deletion_logs add constraint force_failure check (user_id <> 2)`
        await expect(batch.run(scheduled)).rejects.toThrow()
        expect(
            await client`select count(*)::int as n from link_deletion_logs`,
        ).toEqual([{ n: 500 }])
        expect(await client`select count(*)::int as n from links`).toEqual([
            { n: 3 },
        ])

        await client`alter table pg_temp.link_deletion_logs drop constraint force_failure`
        await expect(batch.run(scheduled)).resolves.toBe(1)
        await expect(batch.run(scheduled)).resolves.toBe(0)
        expect(
            await client`select original_url from links order by id`,
        ).toEqual([{ original_url: 'recent' }, { original_url: 'active' }])
        const [log] = await db
            .select()
            .from(schema.linkDeletionLogs)
            .where(sql`user_id = 2`)
        expect(log).toEqual({
            linkId: 501,
            userId: 2,
            savedAt: new Date('2024-01-02T11:25:30+09:00'),
            deletedAt: new Date('2024-01-03T00:00:00+09:00'),
        })
        expect(
            await client`select ((select count(*) from links) + (select count(*) from link_deletion_logs))::int as total`,
        ).toEqual([{ total: 503 }])
    })

    it('본인의 활성 링크만 삭제하고 반복 요청은 최초 삭제 시각을 유지한다', async () => {
        const [link] = await db.execute<{ id: number }>(sql`
            insert into links (user_id,original_url,normalized_url)
            values (4,'mine','mine') returning id::int
        `)
        const deletedAt = new Date()
        const notFound = { response: { error: { errorCode: 930001 } } }
        await expect(
            links.update(5, link.id, { deletedAt }),
        ).rejects.toMatchObject(notFound)
        await links.update(4, link.id, { deletedAt })
        await expect(
            links.update(4, link.id, { deletedAt: new Date(0) }),
        ).rejects.toMatchObject(notFound)
        await expect(
            links.findOwned(4, link.id, { includeRecentlyDeleted: true }),
        ).resolves.toMatchObject({ deletedAt })
    })

    it('배치 실행 전에도 목록·검색·개수와 복구에 같은 기한을 적용한다', async () => {
        const [expired, recent, active] = await db.execute<{
            id: number
            userId: number
            normalizedUrl: string
        }>(sql`
            insert into links (user_id,original_url,normalized_url,title,deleted_at)
            values (3,'expired','expired','match',now()-interval '720 hours'),
                   (3,'recent','recent','match',now()-interval '719 hours'),
                   (3,'active','active','match',null),
                   (4,'other','other','match',now()-interval '1 hour')
            returning id::int, user_id::int as "userId", normalized_url as "normalizedUrl"
        `)
        const scope = listLinksQuerySchema.parse({ deleted: 'true' })
        const search = new SearchRepository(database)
        const page = await links.list(3, scope)
        expect(page.totalCount).toBe(1)
        expect(page.rows.map((row) => row.id)).toEqual([recent.id])
        await expect(
            search.findTitleCandidateIds(3, ['match'], { scope, limit: 10 }),
        ).resolves.toEqual([recent.id])
        await expect(
            search.findTitleCandidateIds(3, ['match'], {
                scope: listLinksQuerySchema.parse({}),
                limit: 10,
            }),
        ).resolves.toEqual([active.id])
        expect((await links.countSystemFolders(3)).recentlyDeleted).toBe(1)
        expect(
            await links.findOwned(3, expired.id, {
                includeRecentlyDeleted: true,
            }),
        ).toBeUndefined()
        await expect(
            links.restore(expired, { updatedAt: new Date() }),
        ).rejects.toMatchObject({ response: { error: { errorCode: 930001 } } })
        await expect(
            links.restore(recent, { updatedAt: new Date() }),
        ).resolves.toMatchObject({ deletedAt: null, folderId: null })
        expect((await links.countSystemFolders(3)).recentlyDeleted).toBe(0)
    })
})
