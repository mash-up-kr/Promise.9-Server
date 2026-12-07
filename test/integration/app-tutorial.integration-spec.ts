import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

import { DatabaseService } from '../../src/config/database/database.service'
import * as schema from '../../src/config/database/schema'
import { SocialAccountRepository } from '../../src/modules/user/repository/social-account.repository'
import { UserRepository } from '../../src/modules/user/repository/user.repository'
import { users } from '../../src/modules/user/schema/user.schema'

const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test')) {
    throw new Error(
        'TEST_DATABASE_URL에 이름이 _test로 끝나는 테스트 DB를 지정해주세요.',
    )
}

const client = postgres(databaseUrl, {
    max: 3,
    connect_timeout: 5,
    connection: { statement_timeout: 10000 },
    onnotice: () => undefined,
})
const db = drizzle(client, { schema, casing: 'snake_case' })
const databaseService = { db } as unknown as DatabaseService
const repository = new UserRepository(
    databaseService,
    new SocialAccountRepository(databaseService),
)

describe('앱 튜토리얼 완료 기록 (PostgreSQL)', () => {
    let userId: number

    beforeAll(async () => {
        await migrate(db, {
            migrationsFolder: join(__dirname, '../../drizzle'),
        })
    }, 30000)

    beforeEach(async () => {
        const [row] = await db
            .insert(users)
            .values({ email: 'tutorial-' + randomUUID() + '@example.com' })
            .returning({ id: users.id })
        userId = row.id
    })

    afterEach(async () => {
        await db.delete(users).where(eq(users.id, userId))
    })

    afterAll(async () => client.end())

    it('새로 가입한 회원은 완료 시각이 비어 있다', async () => {
        const user = await repository.findActiveById(userId)

        expect(user?.appTutorialFinishedAt).toBeNull()
    })

    it('처음 기록한 시각을 남기고 다시 불러도 바꾸지 않는다', async () => {
        const first = await repository.markAppTutorialFinished(userId)
        const second = await repository.markAppTutorialFinished(userId)

        expect(first).toBeInstanceOf(Date)
        expect(second?.toISOString()).toBe(first?.toISOString())
        const user = await repository.findActiveById(userId)
        expect(user?.appTutorialFinishedAt?.toISOString()).toBe(
            first?.toISOString(),
        )
    })

    it('탈퇴한 회원에게는 기록하지 않는다', async () => {
        await db
            .update(users)
            .set({ deletedAt: new Date() })
            .where(eq(users.id, userId))

        await expect(
            repository.markAppTutorialFinished(userId),
        ).resolves.toBeUndefined()
    })
})
