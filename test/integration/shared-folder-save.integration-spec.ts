import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { and, asc, eq, inArray } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

import { BaseException } from '../../src/common/exception/base.exception'
import { DatabaseService } from '../../src/config/database/database.service'
import * as schema from '../../src/config/database/schema'
import { FOLDER_MAX_COUNT } from '../../src/modules/folder/folder.constants'
import { FolderRepository } from '../../src/modules/folder/folder.repository'
import { folders } from '../../src/modules/folder/folder.schema'
import { FOLDER_ERROR } from '../../src/modules/folder/folder-error.constant'
import { SharedFolderRepository } from '../../src/modules/folder/shared-folder.repository'
import { SharedFolderService } from '../../src/modules/folder/shared-folder.service'
import { links } from '../../src/modules/link/link.schema'
import { LinkService } from '../../src/modules/link/link.service'
import { tags } from '../../src/modules/link/tag.schema'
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
const databaseService = { db } as unknown as DatabaseService
const folderRepository = new FolderRepository(databaseService)
const analyzeCopiedLinks = jest.fn()
const service = new SharedFolderService(
    folderRepository,
    new SharedFolderRepository(databaseService, folderRepository),
    { analyzeCopiedLinks } as unknown as LinkService,
)

describe('공유 폴더 저장 (PostgreSQL)', () => {
    let ownerId: number
    let viewerId: number
    let sourceId: number
    const token = () => 'tok' + sourceId.toString().padStart(29, '0')

    beforeAll(async () => {
        await migrate(db, {
            migrationsFolder: join(__dirname, '../../drizzle'),
        })
    }, 30000)

    beforeEach(async () => {
        analyzeCopiedLinks.mockReset()
        const id = randomUUID()
        const accounts = await db
            .insert(users)
            .values([
                { email: 'share-owner-' + id + '@example.com' },
                { email: 'share-viewer-' + id + '@example.com' },
            ])
            .returning({ id: users.id })
        ownerId = accounts[0].id
        viewerId = accounts[1].id

        const [source] = await db
            .insert(folders)
            .values({ userId: ownerId, name: '여행 준비', color: '#61a8ef' })
            .returning({ id: folders.id })
        sourceId = source.id
        await db
            .update(folders)
            .set({ shareToken: token(), sharedAt: new Date() })
            .where(eq(folders.id, sourceId))

        const ownerLinks = await db
            .insert(links)
            .values([
                ownerLink('https://a.example.com', {
                    title: '첫 글',
                    customTitle: '내가 바꾼 제목',
                    createdAt: new Date('2026-11-01T00:00:00Z'),
                }),
                ownerLink('https://b.example.com', {
                    title: '둘째 글',
                    aiSummaryStatus: 'PENDING',
                    aiSummary: null,
                    createdAt: new Date('2026-11-02T00:00:00Z'),
                }),
                ownerLink('https://c.example.com', {
                    title: '지운 글',
                    deletedAt: new Date(),
                }),
            ])
            .returning({ id: links.id })
        await db
            .insert(tags)
            .values([
                tagOf(ownerLinks[0].id, '여행', 'ai'),
                tagOf(ownerLinks[0].id, '내메모', 'user'),
            ])
    })

    afterEach(async () => {
        const ids = [ownerId, viewerId]
        await db.delete(tags).where(inArray(tags.userId, ids))
        await db.delete(links).where(inArray(links.userId, ids))
        await db.delete(folders).where(inArray(folders.userId, ids))
        await db.delete(users).where(inArray(users.id, ids))
    })

    afterAll(async () => client.end())

    function ownerLink(
        url: string,
        values: Partial<typeof links.$inferInsert>,
    ): typeof links.$inferInsert {
        return {
            userId: ownerId,
            folderId: sourceId,
            originalUrl: url,
            normalizedUrl: url,
            domain: new URL(url).hostname,
            metadata: {
                version: 1,
                images: [{ url: url + '/thumb.png', dominantColor: '#123456' }],
            },
            aiSummary: '요약',
            aiSummaryStatus: 'SUCCESS',
            memo: '주인 메모',
            reminderAt: new Date('2027-01-01T00:00:00Z'),
            isFavorite: true,
            ...values,
        }
    }

    function tagOf(linkId: number, name: string, sourceType: string) {
        return {
            userId: ownerId,
            linkId,
            name,
            normalizedName: name,
            sourceType,
        }
    }

    const viewerLink = (url: string, folderId: number | null = null) =>
        db
            .insert(links)
            .values({
                userId: viewerId,
                folderId,
                originalUrl: url,
                normalizedUrl: url,
            })
            .returning({ id: links.id })
            .then(([row]) => row.id)

    const viewerLinks = () =>
        db
            .select()
            .from(links)
            .where(eq(links.userId, viewerId))
            .orderBy(asc(links.id))

    const viewerFolders = () =>
        db.select().from(folders).where(eq(folders.userId, viewerId))

    it('폴더 이름과 색, 링크의 URL, 제목, 썸네일, AI 요약을 복사하고 개인 정보는 빼고 복사한다', async () => {
        const result = await service.save(viewerId, token(), {
            duplicateLinks: 'skip',
        })

        expect(result).toEqual({
            folderId: expect.any(Number),
            isOwner: false,
            alreadySaved: false,
            savedToUnclassified: false,
            savedLinkCount: 2,
            skippedLinkCount: 0,
            movedLinkCount: 0,
        })
        const [copy] = await viewerFolders()
        expect(copy).toEqual(
            expect.objectContaining({
                id: result.folderId,
                name: '여행 준비',
                color: '#61a8ef',
                sourceFolderId: sourceId,
                shareToken: null,
            }),
        )

        const copied = await viewerLinks()
        expect(copied.map((link) => link.originalUrl)).toEqual([
            'https://a.example.com',
            'https://b.example.com',
        ])
        expect(copied[0]).toEqual(
            expect.objectContaining({
                folderId: result.folderId,
                title: '첫 글',
                customTitle: '내가 바꾼 제목',
                aiSummary: '요약',
                aiSummaryStatus: 'SUCCESS',
                metadata: expect.objectContaining({
                    images: [
                        expect.objectContaining({ dominantColor: '#123456' }),
                    ],
                }),
                memo: null,
                reminderAt: null,
                isFavorite: false,
            }),
        )

        const copiedTags = await db
            .select({ name: tags.name, sourceType: tags.sourceType })
            .from(tags)
            .where(eq(tags.userId, viewerId))
        expect(copiedTags).toEqual([{ name: '여행', sourceType: 'ai' }])
    })

    it('분석이 끝나지 않은 링크만 다시 분석하게 넘긴다', async () => {
        await service.save(viewerId, token(), { duplicateLinks: 'skip' })

        const copied = await viewerLinks()
        expect(analyzeCopiedLinks).toHaveBeenCalledWith(viewerId, [
            { linkId: copied[1].id, url: 'https://b.example.com' },
        ])
    })

    it('원본 분석이 실패한 링크는 PENDING 으로 복사해 다시 분석한다', async () => {
        await db
            .update(links)
            .set({ aiSummaryStatus: 'FAILED' })
            .where(
                and(
                    eq(links.userId, ownerId),
                    eq(links.originalUrl, 'https://b.example.com'),
                ),
            )

        await service.save(viewerId, token(), { duplicateLinks: 'skip' })

        const copied = await viewerLinks()
        expect(copied.map((link) => link.aiSummaryStatus)).toEqual([
            'SUCCESS',
            'PENDING',
        ])
        expect(analyzeCopiedLinks).toHaveBeenCalledWith(viewerId, [
            { linkId: copied[1].id, url: 'https://b.example.com' },
        ])
    })

    it('같은 폴더를 다시 저장하면 새로 만들지 않고 기존 복사본을 알려 준다', async () => {
        const first = await service.save(viewerId, token(), {
            duplicateLinks: 'skip',
        })
        const second = await service.save(viewerId, token(), {
            duplicateLinks: 'skip',
        })

        expect(second).toEqual(
            expect.objectContaining({
                folderId: first.folderId,
                alreadySaved: true,
                savedLinkCount: 0,
            }),
        )
        expect(await viewerFolders()).toHaveLength(1)
        expect(await viewerLinks()).toHaveLength(2)
    })

    it('연속으로 눌러도 복사본은 하나만 생긴다', async () => {
        const results = await Promise.all([
            service.save(viewerId, token(), { duplicateLinks: 'skip' }),
            service.save(viewerId, token(), { duplicateLinks: 'skip' }),
            service.save(viewerId, token(), { duplicateLinks: 'skip' }),
        ])

        expect(new Set(results.map((r) => r.folderId)).size).toBe(1)
        expect(results.filter((r) => !r.alreadySaved)).toHaveLength(1)
        expect(await viewerFolders()).toHaveLength(1)
        expect(await viewerLinks()).toHaveLength(2)
    })

    it('건너뛰기를 고르면 이미 저장한 링크는 원래 자리에 둔다', async () => {
        const [mine] = await db
            .insert(folders)
            .values({ userId: viewerId, name: '내 폴더' })
            .returning({ id: folders.id })
        const existing = await viewerLink('https://a.example.com', mine.id)

        const result = await service.save(viewerId, token(), {
            duplicateLinks: 'skip',
        })

        expect(result).toEqual(
            expect.objectContaining({ savedLinkCount: 1, skippedLinkCount: 1 }),
        )
        const [row] = await db
            .select({ folderId: links.folderId })
            .from(links)
            .where(eq(links.id, existing))
        expect(row.folderId).toBe(mine.id)
    })

    it('옮기기를 고르면 이미 저장한 링크를 새 폴더로 옮긴다', async () => {
        const existing = await viewerLink('https://a.example.com')

        const result = await service.save(viewerId, token(), {
            duplicateLinks: 'move',
        })

        expect(result).toEqual(
            expect.objectContaining({
                savedLinkCount: 1,
                skippedLinkCount: 0,
                movedLinkCount: 1,
            }),
        )
        const [row] = await db
            .select({ folderId: links.folderId, memo: links.memo })
            .from(links)
            .where(eq(links.id, existing))
        expect(row.folderId).toBe(result.folderId)
        expect(await viewerLinks()).toHaveLength(2)
    })

    it('폴더가 30개면 폴더 없이 링크만 미분류에 넣고 이미 저장한 링크는 건너뛴다', async () => {
        await db.insert(folders).values(
            Array.from({ length: FOLDER_MAX_COUNT }, (_, index) => ({
                userId: viewerId,
                name: '폴더 ' + index,
            })),
        )
        await viewerLink('https://a.example.com')

        const result = await service.save(viewerId, token(), {
            duplicateLinks: 'move',
        })

        expect(result).toEqual({
            folderId: null,
            isOwner: false,
            alreadySaved: false,
            savedToUnclassified: true,
            savedLinkCount: 1,
            skippedLinkCount: 1,
            movedLinkCount: 0,
        })
        expect(await viewerFolders()).toHaveLength(FOLDER_MAX_COUNT)
        const copied = await viewerLinks()
        expect(copied.map((link) => link.folderId)).toEqual([null, null])
    })

    it('공유한 본인이 저장하면 아무것도 만들지 않고 원본 폴더를 알려 준다', async () => {
        const result = await service.save(ownerId, token(), {
            duplicateLinks: 'skip',
        })

        expect(result).toEqual(
            expect.objectContaining({ folderId: sourceId, isOwner: true }),
        )
        const ownerFolders = await db
            .select({ id: folders.id })
            .from(folders)
            .where(eq(folders.userId, ownerId))
        expect(ownerFolders).toHaveLength(1)
    })

    it('링크가 없는 폴더는 빈 복사본을 만든다', async () => {
        await db
            .update(links)
            .set({ deletedAt: new Date() })
            .where(eq(links.folderId, sourceId))

        const result = await service.save(viewerId, token(), {
            duplicateLinks: 'skip',
        })

        expect(result).toEqual(
            expect.objectContaining({ savedLinkCount: 0, alreadySaved: false }),
        )
        expect(await viewerFolders()).toHaveLength(1)
    })

    it('공유가 꺼진 폴더는 404 로 막고 이미 만든 복사본은 그대로 둔다', async () => {
        const first = await service.save(viewerId, token(), {
            duplicateLinks: 'skip',
        })
        const oldToken = token()
        await db
            .update(folders)
            .set({ shareToken: null, sharedAt: null })
            .where(eq(folders.id, sourceId))

        await expect(
            service.save(viewerId, oldToken, { duplicateLinks: 'skip' }),
        ).rejects.toEqual(new BaseException(FOLDER_ERROR.SHARE_NOT_FOUND))
        const kept = await db
            .select({ id: folders.id })
            .from(folders)
            .where(
                and(
                    eq(folders.userId, viewerId),
                    eq(folders.id, first.folderId ?? 0),
                ),
            )
        expect(kept).toHaveLength(1)
    })

    describe('저장 전 상태', () => {
        it('처음 보는 사람에게는 링크 수와 겹치는 링크 수를 알려 준다', async () => {
            await viewerLink('https://b.example.com')

            await expect(
                service.getSaveStatus(viewerId, token()),
            ).resolves.toEqual({
                isOwner: false,
                folderId: null,
                savedFolderId: null,
                linkCount: 2,
                duplicateLinkCount: 1,
                folderLimitReached: false,
            })
        })

        it('이미 저장했으면 복사본 ID 를 알려 준다', async () => {
            const saved = await service.save(viewerId, token(), {
                duplicateLinks: 'skip',
            })

            await expect(
                service.getSaveStatus(viewerId, token()),
            ).resolves.toEqual(
                expect.objectContaining({ savedFolderId: saved.folderId }),
            )
        })

        it('공유한 본인에게는 원본 폴더 ID 를 알려 준다', async () => {
            await expect(
                service.getSaveStatus(ownerId, token()),
            ).resolves.toEqual(
                expect.objectContaining({ isOwner: true, folderId: sourceId }),
            )
        })

        it('폴더가 30개면 한도라고 알려 준다', async () => {
            await db.insert(folders).values(
                Array.from({ length: FOLDER_MAX_COUNT }, (_, index) => ({
                    userId: viewerId,
                    name: '폴더 ' + index,
                })),
            )

            await expect(
                service.getSaveStatus(viewerId, token()),
            ).resolves.toEqual(
                expect.objectContaining({ folderLimitReached: true }),
            )
        })
    })
})
