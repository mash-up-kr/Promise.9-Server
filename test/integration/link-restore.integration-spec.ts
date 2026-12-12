import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

import { DatabaseService } from '../../src/config/database/database.service'
import * as schema from '../../src/config/database/schema'
import { LinkRepository } from '../../src/modules/link/link.repository'
import { LinkService } from '../../src/modules/link/link.service'

const url = process.env.TEST_DATABASE_URL
if (!url || !new URL(url).pathname.endsWith('_test')) {
    throw new Error(
        'TEST_DATABASE_URL에 이름이 _test로 끝나는 테스트 DB를 지정해주세요.',
    )
}
const client = postgres(url, { max: 3, onnotice: () => undefined })
const db = drizzle(client, { schema, casing: 'snake_case' })
const repository = new LinkRepository({ db } as unknown as DatabaseService)
const service = new LinkService(
    repository,
    {} as never,
    { dispatch: jest.fn() } as never,
    {} as never,
)

describe('동일 URL 저장과 복구 (PostgreSQL)', () => {
    let userId: number
    const linkUrl = 'https://example.com/article'

    beforeAll(async () => {
        await migrate(db, {
            migrationsFolder: join(__dirname, '../../drizzle'),
        })
    }, 30000)

    beforeEach(async () => {
        const [user] = await db
            .insert(schema.users)
            .values({ email: `${randomUUID()}@example.com` })
            .returning({ id: schema.users.id })
        userId = user.id
    })

    afterEach(async () => {
        await db.delete(schema.links).where(eq(schema.links.userId, userId))
        await db.delete(schema.users).where(eq(schema.users.id, userId))
    })

    afterAll(async () => {
        await client.end()
    })

    it('재저장한 링크의 ID로 복구를 거부하고 두 링크를 그대로 유지한다', async () => {
        const original = await service.create(userId, {
            url: linkUrl,
            memo: '원본',
        })
        await service.remove(userId, original.linkId)
        const saved = await service.create(userId, {
            url: linkUrl + '/?utm_source=test#section',
            memo: '재저장',
        })
        const readLinks = () =>
            db
                .select()
                .from(schema.links)
                .where(eq(schema.links.userId, userId))
                .orderBy(schema.links.id)
        const before = await readLinks()

        await expect(
            service.restore(userId, original.linkId),
        ).rejects.toMatchObject({
            status: 409,
            response: { error: { errorCode: 930003, linkId: saved.linkId } },
        })
        expect(await readLinks()).toEqual(before)

        await service.remove(userId, saved.linkId)
        await expect(
            service.restore(userId, original.linkId),
        ).resolves.toMatchObject({
            linkId: original.linkId,
            folderId: null,
        })
    })

    it('저장과 복구가 동시에 시도되면 한 건만 활성화하고 다른 요청에는 활성 링크 ID를 반환한다', async () => {
        const original = await service.create(userId, { url: linkUrl })
        await service.remove(userId, original.linkId)

        // 저장의 중복 선검사를 통과한 뒤 DB에서 복구와 경합하는 상황이다.
        const results = await Promise.allSettled([
            repository.insert({
                userId,
                originalUrl: linkUrl,
                normalizedUrl: linkUrl,
            }),
            service.restore(userId, original.linkId),
        ])
        const active = await repository.findActiveByNormalizedUrl(
            userId,
            linkUrl,
        )
        expect(active).toBeDefined()
        expect(
            results.filter((result) => result.status === 'fulfilled'),
        ).toHaveLength(1)
        expect(
            results.find((result) => result.status === 'rejected'),
        ).toMatchObject({
            reason: {
                status: 409,
                response: { error: { errorCode: 930003, linkId: active?.id } },
            },
        })
    })
})
