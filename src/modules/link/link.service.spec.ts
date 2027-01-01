import { Logger } from '@nestjs/common'

import { decodeCursor } from '../../common/pagination/cursor'

import { RelatedLinkService } from './related/related-link.service'
import { LinkListRow, LinkRepository } from './link.repository'
import { LinkRow } from './link.schema'
import { LinkService } from './link.service'

describe('LinkService', () => {
    it('링크 일괄 폴더 이동을 repository에 위임한다', async () => {
        const result = {
            requestedCount: 2,
            movedCount: 1,
            unchangedCount: 1,
            folderId: 7,
        }
        const linkRepository = {
            moveToFolder: jest.fn().mockResolvedValue(result),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            {} as never,
        )

        await expect(
            service.moveToFolder(3, { linkIds: [42, 43], folderId: 7 }),
        ).resolves.toEqual(result)
        expect(linkRepository.moveToFolder).toHaveBeenCalledWith(3, [42, 43], 7)
    })

    it.each([
        ['바꾸면', '2026-12-01T00:00:00.000Z'],
        ['해제하면', null],
    ])(
        '리마인드 시각을 %s 이전 회차를 끊어 지난 일정의 알림을 다시 보내지 않는다',
        async (_, reminderAt) => {
            const linkRepository = {
                findOwned: jest.fn().mockResolvedValue({ id: 42 }),
                update: jest.fn().mockResolvedValue({ id: 42 }),
            }
            const service = new LinkService(
                linkRepository as unknown as LinkRepository,
                {} as never,
                {} as never,
                {} as never,
            )

            await service.update(3, 42, { reminderAt })

            expect(linkRepository.update).toHaveBeenCalledWith(
                3,
                42,
                expect.objectContaining({ reminderOccurrenceId: null }),
            )
        },
    )

    it('리마인드와 무관한 수정은 진행 중인 회차를 유지한다', async () => {
        const linkRepository = {
            findOwned: jest.fn().mockResolvedValue({ id: 42 }),
            update: jest.fn().mockResolvedValue({ id: 42 }),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            {} as never,
        )

        await service.update(3, 42, { isFavorite: true })

        expect(linkRepository.update).toHaveBeenCalledWith(
            3,
            42,
            expect.not.objectContaining({ reminderOccurrenceId: null }),
        )
    })

    it('링크를 삭제하면 진행 중인 리마인드 회차를 끊는다', async () => {
        const linkRepository = {
            findOwned: jest.fn().mockResolvedValue({ id: 42 }),
            update: jest.fn().mockResolvedValue({ id: 42 }),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            {} as never,
        )

        await service.remove(3, 42)

        expect(linkRepository.update).toHaveBeenCalledWith(
            3,
            42,
            expect.objectContaining({ reminderOccurrenceId: null }),
        )
    })

    it.each([
        ['이미 지난 리마인드는 비운다', '2020-01-01T00:00:00.000Z', null],
        [
            '아직 오지 않은 리마인드는 유지한다',
            '2999-01-01T00:00:00.000Z',
            undefined,
        ],
    ])('삭제한 링크를 복구할 때 %s', async (_, reminderAt, expected) => {
        const linkRepository = {
            findOwned: jest.fn().mockResolvedValue({
                id: 42,
                userId: 3,
                normalizedUrl: 'https://example.com/',
                deletedAt: new Date('2026-11-01T00:00:00.000Z'),
                reminderAt: new Date(reminderAt),
            }),
            restore: jest
                .fn()
                .mockResolvedValue({ id: 42, updatedAt: new Date() }),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            {} as never,
        )

        await service.restore(3, 42)

        expect(linkRepository.restore).toHaveBeenCalledWith(
            expect.objectContaining({ id: 42, userId: 3 }),
            expected === null
                ? expect.objectContaining({ reminderAt: null })
                : expect.not.objectContaining({ reminderAt: null }),
        )
    })

    it('전체 링크 페이지 cursor에 저장 시각의 DB microsecond 값을 그대로 사용한다', async () => {
        const first = {
            id: 79,
            title: '첫 링크',
            domain: 'example.com',
            metadata: null,
            createdAt: new Date('2026-08-08T08:10:14.443Z'),
            reminderAt: new Date('2026-08-20T12:00:00.000Z'),
            aiSummaryStatus: 'PENDING',
            cursorValue: '2026-08-08T08:10:14.443365Z',
        } as LinkListRow
        const second = {
            ...first,
            id: 78,
            title: '둘째 링크',
            cursorValue: '2026-08-08T08:10:14.443300Z',
        }
        const linkRepository = {
            list: jest.fn().mockResolvedValue({
                rows: [first, second],
                totalCount: 2,
            }),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            {} as never,
        )

        const result = await service.list(1, {
            unassigned: false,
            favorite: false,
            reminder: false,
            deleted: false,
            sortBy: 'savedAt',
            order: 'desc',
            limit: 1,
        })

        expect(linkRepository.list).toHaveBeenCalledTimes(1)
        expect(result.pagination.hasNext).toBe(true)
        expect(decodeCursor(result.pagination.nextCursor!)).toEqual({
            v: first.cursorValue,
            id: first.id,
        })
        expect(result.links[0].reminderAt).toEqual(first.reminderAt)
        expect(result.links[0].processingStatus).toBe('PENDING')
    })

    it('목록 응답의 processingStatus는 상세와 같이 개발자 검토 상태를 SUCCESS로 감춘다', async () => {
        const rows = ['NEEDS_REVIEW', 'SUCCESS', 'FAILED'].map(
            (aiSummaryStatus, index) =>
                ({
                    id: 90 - index,
                    title: null,
                    domain: 'example.com',
                    metadata: null,
                    createdAt: new Date('2026-08-08T00:00:00.000Z'),
                    reminderAt: null,
                    aiSummaryStatus,
                    cursorValue: `2026-08-08T00:00:00.00000${index}Z`,
                }) as LinkListRow,
        )
        const linkRepository = {
            list: jest.fn().mockResolvedValue({ rows, totalCount: 3 }),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            {} as never,
        )

        const result = await service.list(1, {
            unassigned: false,
            favorite: false,
            reminder: false,
            deleted: false,
            sortBy: 'savedAt',
            order: 'desc',
            limit: 9,
        })

        expect(result.links.map((link) => link.processingStatus)).toEqual([
            'SUCCESS',
            'SUCCESS',
            'FAILED',
        ])
    })

    it('최근 삭제 링크 페이지 cursor에 삭제 시각의 DB microsecond 값을 그대로 사용한다', async () => {
        const first = {
            id: 79,
            title: '최근 삭제 링크',
            domain: 'example.com',
            metadata: null,
            createdAt: new Date('2026-07-01T00:00:00.000Z'),
            deletedAt: new Date('2026-08-08T08:10:14.443Z'),
            reminderAt: null,
            cursorValue: '2026-08-08T08:10:14.443365Z',
        } as LinkListRow
        const second = {
            ...first,
            id: 78,
            cursorValue: '2026-08-08T08:10:14.443300Z',
        }
        const linkRepository = {
            list: jest.fn().mockResolvedValue({
                rows: [first, second],
                totalCount: 2,
            }),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            {} as never,
        )
        const input = {
            unassigned: false,
            favorite: false,
            reminder: false,
            deleted: true,
            sortBy: 'deletedAt' as const,
            order: 'desc' as const,
            limit: 1,
        }

        const result = await service.list(1, input)

        expect(linkRepository.list).toHaveBeenCalledWith(1, input)
        expect(result).toMatchObject({
            pagination: { hasNext: true, limit: 1 },
            totalCount: 2,
        })
        expect(decodeCursor(result.pagination.nextCursor!)).toEqual({
            v: first.cursorValue,
            id: first.id,
        })
    })

    it('상세 링크의 폴더 색상과 관련 링크를 응답에 포함한다', async () => {
        const link = {
            id: 10,
            userId: 7,
            folderId: 3,
            originalUrl: 'https://example.com/source',
            title: '원본 링크',
            domain: 'example.com',
            metadata: null,
            embedding: [1, 0],
            createdAt: new Date('2026-08-08T00:00:00.000Z'),
            isFavorite: false,
            viewedAt: null,
            aiSummaryStatus: 'SUCCESS',
            aiSummary: '요약',
            memo: null,
        } as LinkRow
        const tagRows = [
            {
                id: 1,
                name: 'AI',
                normalizedName: 'ai',
                sourceType: 'ai',
                sortOrder: 1,
            },
        ]
        const linkRepository = {
            findOwned: jest.fn().mockResolvedValue(link),
            findFolder: jest.fn().mockResolvedValue({
                id: 3,
                name: '디자인',
                color: '#d5d76a',
            }),
            findTags: jest.fn().mockResolvedValue(tagRows),
        }
        const relatedLinkService = {
            relatedLinks: jest.fn().mockResolvedValue([
                {
                    linkId: 11,
                    title: '관련 링크',
                    thumbnailUrl: null,
                },
            ]),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            relatedLinkService as unknown as RelatedLinkService,
        )

        const result = await service.detail(7, 10)

        expect(relatedLinkService.relatedLinks).toHaveBeenCalledWith(7, {
            id: 10,
            folderId: 3,
            title: '원본 링크',
            embedding: [1, 0],
            normalizedTags: ['ai'],
        })
        expect(result.folder).toEqual({
            folderId: 3,
            folderName: '디자인',
            color: '#d5d76a',
        })
        expect(result.relatedLinks).toEqual([
            { linkId: 11, title: '관련 링크', thumbnailUrl: null },
        ])
    })

    it('개발자 검토 상태는 상세 응답에서 SUCCESS로 감춘다', async () => {
        const link = {
            id: 10,
            userId: 7,
            folderId: null,
            originalUrl: 'https://example.com/source',
            title: '원본 링크',
            domain: 'example.com',
            metadata: null,
            embedding: null,
            createdAt: new Date('2026-08-08T00:00:00.000Z'),
            isFavorite: false,
            viewedAt: null,
            aiSummaryStatus: 'NEEDS_REVIEW',
            aiSummary: '로그인이 필요한 페이지예요.',
            memo: null,
        } as LinkRow
        const linkRepository = {
            findOwned: jest.fn().mockResolvedValue(link),
            findTags: jest.fn().mockResolvedValue([]),
        }
        const relatedLinkService = {
            relatedLinks: jest.fn().mockResolvedValue([]),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            relatedLinkService as unknown as RelatedLinkService,
        )

        const result = await service.detail(7, 10)

        expect(result.processingStatus).toBe('SUCCESS')
        expect(result.aiSummary).toBe('로그인이 필요한 페이지예요.')
    })

    it('관련 링크 조회가 실패해도 상세 응답을 빈 관련 링크 목록으로 반환한다', async () => {
        const link = {
            id: 10,
            userId: 7,
            folderId: null,
            originalUrl: 'https://example.com/source',
            title: '원본 링크',
            domain: 'example.com',
            metadata: null,
            embedding: null,
            createdAt: new Date('2026-08-08T00:00:00.000Z'),
            isFavorite: false,
            viewedAt: null,
            aiSummaryStatus: 'SUCCESS',
            aiSummary: null,
            memo: null,
        } as LinkRow
        const linkRepository = {
            findOwned: jest.fn().mockResolvedValue(link),
            findTags: jest.fn().mockResolvedValue([]),
        }
        const relatedLinkService = {
            relatedLinks: jest.fn().mockRejectedValue(new Error('DB error')),
        }
        const loggerWarnSpy = jest
            .spyOn(Logger.prototype, 'warn')
            .mockImplementation()
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            relatedLinkService as unknown as RelatedLinkService,
        )

        await expect(service.detail(7, 10)).resolves.toMatchObject({
            relatedLinks: [],
        })
        expect(loggerWarnSpy).toHaveBeenCalledWith(
            '관련 링크 조회에 실패해 빈 목록을 반환합니다. linkId=10 error=DB error',
        )

        loggerWarnSpy.mockRestore()
    })

    it('이미 저장한 동일 URL이면 기존 링크 ID와 함께 409로 거부한다', async () => {
        const linkRepository = {
            findActiveByNormalizedUrl: jest.fn().mockResolvedValue({ id: 55 }),
        }
        const service = new LinkService(
            linkRepository as unknown as LinkRepository,
            {} as never,
            {} as never,
            {} as never,
        )

        await expect(
            service.create(1, { url: 'https://example.com' }),
        ).rejects.toMatchObject({
            status: 409,
            response: {
                error: {
                    errorCode: 930003,
                    linkId: 55,
                },
            },
        })
    })
})

describe('LinkService 사용자 지정 제목', () => {
    const build = (customTitle: string | null = '내 제목') => {
        const row = {
            id: 42,
            userId: 7,
            originalUrl: 'https://example.com',
            title: '수집 제목',
            customTitle,
            folderId: null,
            metadata: null,
            createdAt: new Date(),
            aiSummaryStatus: 'SUCCESS',
        } as LinkRow
        const repository = {
            findOwned: jest.fn().mockResolvedValue(row),
            findActiveByNormalizedUrl: jest.fn().mockResolvedValue(undefined),
            insert: jest
                .fn<
                    ReturnType<LinkRepository['insert']>,
                    Parameters<LinkRepository['insert']>
                >()
                .mockResolvedValue(row),
            update: jest
                .fn<
                    ReturnType<LinkRepository['update']>,
                    Parameters<LinkRepository['update']>
                >()
                .mockImplementation((_userId, _linkId, patch) =>
                    Promise.resolve({ ...row, ...patch }),
                ),
            findTags: jest.fn().mockResolvedValue([]),
            list: jest.fn().mockResolvedValue({ rows: [row], totalCount: 1 }),
        }
        const dispatcher = { dispatch: jest.fn() }
        const service = new LinkService(
            repository as unknown as LinkRepository,
            {} as never,
            dispatcher as never,
            { relatedLinks: jest.fn().mockResolvedValue([]) } as never,
        )
        return { service, repository, dispatcher }
    }

    it('생성 시 수집 제목과 분리해 저장한다', async () => {
        const { service, repository } = build()
        expect(
            await service.create(7, {
                url: 'https://example.com',
                customTitle: '내 제목',
            }),
        ).toMatchObject({ title: '내 제목', customTitle: '내 제목' })
        expect(repository.insert).toHaveBeenCalledWith(
            expect.objectContaining({ customTitle: '내 제목' }),
        )
        expect(repository.insert.mock.calls[0][0]).not.toHaveProperty('title')
    })

    it.each(['바꾼 제목', null])(
        '제목 설정과 해제 시 원본을 보존하고 임베딩을 갱신한다',
        async (customTitle) => {
            const { service, repository, dispatcher } = build()
            expect(await service.update(7, 42, { customTitle })).toMatchObject({
                title: customTitle ?? '수집 제목',
                customTitle,
            })
            expect(repository.update.mock.calls[0][2]).not.toHaveProperty(
                'title',
            )
            expect(dispatcher.dispatch).toHaveBeenCalledWith(
                { linkId: 42, userId: 7, url: 'https://example.com' },
                ['EMBEDDING'],
            )
        },
    )

    it('제목을 생략하면 기존 사용자 제목을 유지한다', async () => {
        const { service, repository, dispatcher } = build()
        expect(await service.update(7, 42, { isFavorite: true })).toMatchObject(
            { title: '내 제목', customTitle: '내 제목' },
        )
        expect(repository.update.mock.calls[0][2]).not.toHaveProperty(
            'customTitle',
        )
        expect(dispatcher.dispatch).not.toHaveBeenCalled()
    })

    it.each(['내 제목', null])(
        '상세와 목록에서 사용자 제목을 우선하고 없으면 수집 제목을 반환한다',
        async (customTitle) => {
            const { service } = build(customTitle)
            expect(await service.detail(7, 42)).toMatchObject({
                title: customTitle ?? '수집 제목',
                customTitle,
                collectedTitle: '수집 제목',
            })
            const result = await service.list(7, {
                unassigned: false,
                favorite: false,
                reminder: false,
                deleted: false,
                sortBy: 'savedAt',
                order: 'desc',
                limit: 9,
            })
            expect(result.links[0].title).toBe(customTitle ?? '수집 제목')
            expect(result.links[0]).not.toHaveProperty('collectedTitle')
        },
    )

    it('제목을 수집하기 전이면 상세의 수집 제목은 null이다', async () => {
        const { service, repository } = build()
        repository.findOwned.mockResolvedValue({
            id: 42,
            userId: 7,
            originalUrl: 'https://example.com',
            title: null,
            customTitle: '내 제목',
            folderId: null,
            metadata: null,
            createdAt: new Date(),
            aiSummaryStatus: 'PENDING',
        })
        expect(await service.detail(7, 42)).toMatchObject({
            title: '내 제목',
            customTitle: '내 제목',
            collectedTitle: null,
            processingStatus: 'PENDING',
        })
    })
})
