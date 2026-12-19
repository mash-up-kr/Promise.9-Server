import { join } from 'node:path'

import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

import { EMBEDDING_DIMENSIONS } from '../../src/common/constants/llm'
import { buildCursorPage } from '../../src/common/pagination/cursor'
import { DatabaseService } from '../../src/config/database/database.service'
import { listLinksQuerySchema } from '../../src/modules/link/dto/link.dto'
import { EmbeddingService } from '../../src/modules/link/embedding/embedding.service'
import { SearchRepository } from '../../src/modules/link/search/search.repository'
import { SearchService } from '../../src/modules/link/search/search.service'
import { toSearchCursorPayload } from '../../src/modules/link/search/search.util'

const url = process.env.TEST_DATABASE_URL
if (!url || !new URL(url).pathname.endsWith('_test')) {
    throw new Error(
        'TEST_DATABASE_URL에 이름이 _test로 끝나는 테스트 DB를 지정해주세요.',
    )
}
const client = postgres(url, { max: 1, onnotice: () => undefined })
const db = drizzle(client, { casing: 'snake_case' })
const repository = new SearchRepository({ db } as unknown as DatabaseService)
const embedQuery = jest.fn()
const queryVector = [1, ...Array<number>(EMBEDDING_DIMENSIONS - 1).fill(0)]
const unrelatedVector = [
    0,
    1,
    ...Array<number>(EMBEDDING_DIMENSIONS - 2).fill(0),
]
const service = new SearchService(
    { embedQuery } as unknown as EmbeddingService,
    repository,
)

describe('링크 키워드 검색 (PostgreSQL)', () => {
    beforeAll(async () => {
        await migrate(db, {
            migrationsFolder: join(__dirname, '../../drizzle'),
        })
        for (const table of ['links', 'folders', 'tags']) {
            await client`create temp table ${client(table)} (like public.${client(table)} including all)`
        }
        await client`insert into pg_temp.folders (user_id, name) values (1, '여행 계획')`
        await client`insert into pg_temp.links (user_id, original_url, normalized_url, title, ai_summary, memo, folder_id)
            select 1, n::text, n::text,
                case when n between 1 and 35 then '여행' end,
                case when n between 36 and 70 then '여행' end,
                case when n between 71 and 105 then '다음 여 행에서 보기' end,
                case when n between 106 and 140 then 1 end
            from generate_series(1,175) n`
        await client`insert into pg_temp.tags (user_id, link_id, name, normalized_name, source_type)
            select 1, n, '여행', '여행', 'user' from generate_series(141,175) n`
        await client`insert into pg_temp.links (user_id, original_url, normalized_url, ai_summary, memo, deleted_at)
            values (1, '여행', 'url', null, null, null),
                   (2, 'other', 'other', '여행', null, null),
                   (1, 'deleted', 'deleted', null, '여행', now()),
                   (1, 'both', 'both', '여행', '여행', null)`
        await client`insert into pg_temp.folders (user_id, name) values (3, '자료')`
        await client`insert into pg_temp.links (user_id, folder_id, original_url, normalized_url, ai_summary, memo, embedding)
            values (3, 2, 'summary', 'summary', '면접', null, ${JSON.stringify(unrelatedVector)}),
                   (3, 2, 'memo', 'memo', null, '면접', ${JSON.stringify(unrelatedVector)}),
                   (3, 2, '면접', 'url', null, null, ${JSON.stringify(unrelatedVector)}),
                   (3, 2, 'vector', 'vector', null, null, ${JSON.stringify(queryVector)}),
                   (3, null, 'unassigned', 'unassigned', '면접', '면접', null)`
    }, 30000)

    afterAll(async () => {
        await client.end()
    })

    it('다섯 필드의 일치 결과를 30개 이후에도 중복이나 누락 없이 반환한다', async () => {
        embedQuery.mockRejectedValue(new Error('offline'))
        const ids: number[] = []
        let cursor: string | undefined
        do {
            const input = listLinksQuerySchema.parse({
                q: '여행 맛집',
                cursor,
                limit: 30,
            })
            const result = await service.search(1, input)
            expect(result.totalCount).toBe(176)
            const page = buildCursorPage(
                result.rows,
                input.limit,
                ({ row, score }) =>
                    toSearchCursorPayload({ id: row.id, score }),
            )
            ids.push(...page.rows.map(({ row }) => row.id))
            expect(ids.length).toBeLessThanOrEqual(result.totalCount)
            cursor = page.pagination.nextCursor ?? undefined
        } while (cursor)
        expect(ids.sort((a, b) => a - b)).toEqual([
            ...Array.from({ length: 175 }, (_, index) => index + 1),
            179,
        ])
    })

    it('폴더 안에서 벡터 유사도가 0인 메모·요약 일치도 남기며 URL 단독 일치는 제외한다', async () => {
        embedQuery.mockResolvedValue(queryVector)
        const input = listLinksQuerySchema.parse({ q: '면접', folderId: 2 })
        const result = await service.search(3, input)
        expect(result.totalCount).toBe(3)
        expect(result.rows.map(({ score }) => score)).toEqual([0.3, 0.25, 0.05])
    })
})
