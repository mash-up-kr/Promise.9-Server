import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

import { BaseException } from '../../src/common/exception/base.exception'
import { DatabaseService } from '../../src/config/database/database.service'
import * as schema from '../../src/config/database/schema'
import { FOLDER_MAX_COUNT } from '../../src/modules/folder/folder.constants'
import { FolderRepository } from '../../src/modules/folder/folder.repository'
import { folders } from '../../src/modules/folder/folder.schema'
import { FolderService } from '../../src/modules/folder/folder.service'
import { FOLDER_ERROR } from '../../src/modules/folder/folder-error.constant'
import { LinkService } from '../../src/modules/link/link.service'
import { users } from '../../src/modules/user/schema/user.schema'

const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test')) {
    throw new Error(
        'TEST_DATABASE_URL에 이름이 _test로 끝나는 테스트 DB를 지정해주세요.',
    )
}

const client = postgres(databaseUrl, {
    max: 5,
    connect_timeout: 5,
    connection: { statement_timeout: 10000 },
    onnotice: () => undefined,
})
const db = drizzle(client, { schema, casing: 'snake_case' })
const service = new FolderService(
    new FolderRepository({ db } as unknown as DatabaseService),
    {} as LinkService,
)

describe('폴더 이름 중복 허용과 개수 한도 (PostgreSQL)', () => {
    let userId: number

    beforeAll(async () => {
        await migrate(db, {
            migrationsFolder: join(__dirname, '../../drizzle'),
        })
    }, 30000)

    beforeEach(async () => {
        const [row] = await db
            .insert(users)
            .values({ email: 'folder-' + randomUUID() + '@example.com' })
            .returning({ id: users.id })
        userId = row.id
    })

    afterEach(async () => {
        await db.delete(folders).where(eq(folders.userId, userId))
        await db.delete(users).where(eq(users.id, userId))
    })

    afterAll(async () => client.end())

    const fillFolders = (count: number) =>
        db.insert(folders).values(
            Array.from({ length: count }, (_, index) => ({
                userId,
                name: '폴더 ' + index,
            })),
        )

    it('같은 이름의 폴더를 여러 개 만들 수 있다', async () => {
        const first = await service.create(userId, {
            folderName: '읽을 글',
            color: '#000000',
        })
        const second = await service.create(userId, {
            folderName: '읽을 글',
            color: '#000000',
        })

        expect(second.folderId).not.toBe(first.folderId)
        expect(second.folderName).toBe('읽을 글')
    })

    it('다른 폴더와 같은 이름으로 바꿀 수 있다', async () => {
        await service.create(userId, { folderName: '디자인', color: '#000000' })
        const other = await service.create(userId, {
            folderName: '개발',
            color: '#000000',
        })

        await expect(
            service.update(userId, other.folderId, {
                folderName: '디자인',
                color: '#000000',
            }),
        ).resolves.toEqual(
            expect.objectContaining({ folderName: '디자인', color: '#000000' }),
        )
    })

    it('폴더가 30개면 더 만들지 못하고 920005 를 준다', async () => {
        await fillFolders(FOLDER_MAX_COUNT - 1)
        await service.create(userId, {
            folderName: '서른 번째',
            color: '#000000',
        })

        await expect(
            service.create(userId, {
                folderName: '서른한 번째',
                color: '#000000',
            }),
        ).rejects.toEqual(new BaseException(FOLDER_ERROR.LIMIT_EXCEEDED))
    })

    it('29개일 때 동시에 만들어도 하나만 만들어진다', async () => {
        await fillFolders(FOLDER_MAX_COUNT - 1)

        const results = await Promise.allSettled([
            service.create(userId, { folderName: 'A', color: '#000000' }),
            service.create(userId, { folderName: 'B', color: '#000000' }),
            service.create(userId, { folderName: 'C', color: '#000000' }),
        ])

        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
        const rows = await db
            .select({ id: folders.id })
            .from(folders)
            .where(eq(folders.userId, userId))
        expect(rows).toHaveLength(FOLDER_MAX_COUNT)
    })
})
