import { Logger, NotFoundException } from '@nestjs/common'

import { BaseException } from '../../../common/exception/base.exception'
import { AiService } from '../../ai/ai.service'
import { ImageColorService } from '../../image-color/image-color.service'
import { LinkContentService } from '../content/link-content.service'
import { EmbeddingService } from '../embedding/embedding.service'
import { LinkRepository, LinkUpdatePatch } from '../link.repository'
import { LinkMetadata } from '../link.schema'
import { LINK_ERROR } from '../link-error.constant'

import {
    LINK_ANALYSIS_MAX_ATTEMPTS,
    LINK_ANALYSIS_TASKS,
} from './link-analysis.constant'
import { LinkAnalysisDispatcher } from './link-analysis.dispatcher'
import { LinkAnalysisQueuePublisher } from './link-analysis.publisher'
import { LinkAnalysisService } from './link-analysis.service'
import {
    LinkAnalysisRetryMessage,
    LinkAnalysisTask,
    LinkAnalysisTaskResult,
} from './link-analysis.type'

const INPUT = {
    linkId: 1,
    userId: 2,
    url: 'https://example.com/article',
}

const findResult = (
    results: LinkAnalysisTaskResult[],
    task: LinkAnalysisTask,
) => results.find((result) => result.task === task)

describe('LinkAnalysisService', () => {
    let service: LinkAnalysisService
    let linkRepository: jest.Mocked<
        Pick<
            LinkRepository,
            'findAnalysisMetadata' | 'updateActive' | 'replaceAiTags'
        >
    >
    let linkContentService: jest.Mocked<Pick<LinkContentService, 'collect'>>
    let aiService: jest.Mocked<Pick<AiService, 'generateLinkAnalysis'>>
    let embeddingService: jest.Mocked<Pick<EmbeddingService, 'embedLink'>>
    let imageColorService: jest.Mocked<
        Pick<ImageColorService, 'extractFromUrl'>
    >
    let analysisMetadata: LinkMetadata | null
    let updatePatches: Array<Record<string, unknown>>
    let loggerErrorSpy: jest.SpyInstance
    let loggerWarnSpy: jest.SpyInstance

    beforeEach(() => {
        analysisMetadata = null
        updatePatches = []
        linkRepository = {
            findAnalysisMetadata: jest.fn().mockImplementation(() =>
                Promise.resolve({
                    id: INPUT.linkId,
                    metadata: analysisMetadata,
                }),
            ),
            updateActive: jest
                .fn()
                .mockImplementation((_userId, _linkId, patch) => {
                    const typedPatch = patch as LinkUpdatePatch

                    updatePatches.push(typedPatch)
                    if (typedPatch.metadata !== undefined) {
                        analysisMetadata = typedPatch.metadata
                    }
                    return Promise.resolve(undefined)
                }),
            replaceAiTags: jest.fn().mockResolvedValue(undefined),
        }
        linkContentService = {
            collect: jest.fn().mockResolvedValue(null),
        }
        aiService = {
            generateLinkAnalysis: jest.fn().mockResolvedValue({
                summary: '요약',
                tags: [],
                needsReview: false,
                reviewReason: null,
            }),
        }
        embeddingService = {
            embedLink: jest.fn().mockResolvedValue(true),
        }
        imageColorService = {
            extractFromUrl: jest.fn().mockResolvedValue({
                hex: '#a0d4fc',
                rgb: [160, 212, 252],
                textColor: '#000',
                luminance: 0.62,
                isDark: false,
                source: 'node-vibrant.lightVibrant',
            }),
        }
        loggerErrorSpy = jest
            .spyOn(Logger.prototype, 'error')
            .mockImplementation()
        loggerWarnSpy = jest
            .spyOn(Logger.prototype, 'warn')
            .mockImplementation()

        service = new LinkAnalysisService(
            linkRepository as unknown as LinkRepository,
            linkContentService as unknown as LinkContentService,
            aiService as unknown as AiService,
            embeddingService as unknown as EmbeddingService,
            imageColorService as unknown as ImageColorService,
        )
    })

    afterEach(() => {
        loggerErrorSpy.mockRestore()
        loggerWarnSpy.mockRestore()
    })

    describe('dispatcher와 요약 상태 전이', () => {
        let dispatcher: LinkAnalysisDispatcher
        let publishRetry: jest.Mock<Promise<void>, [LinkAnalysisRetryMessage]>
        let retryMessage: LinkAnalysisRetryMessage
        let loggerLogSpy: jest.SpyInstance
        const savedStatuses = () =>
            updatePatches
                .filter((patch) => patch.aiSummaryStatus !== undefined)
                .map((patch) => patch.aiSummaryStatus)

        beforeEach(() => {
            publishRetry = jest
                .fn<Promise<void>, [LinkAnalysisRetryMessage]>()
                .mockImplementation((message) => {
                    retryMessage = message
                    return Promise.resolve()
                })
            dispatcher = new LinkAnalysisDispatcher(service, {
                publishRetry,
            } as unknown as LinkAnalysisQueuePublisher)
            loggerLogSpy = jest
                .spyOn(Logger.prototype, 'log')
                .mockImplementation()
        })

        afterEach(() => {
            loggerLogSpy.mockRestore()
        })

        it('일시 실패와 재시도 대기·실행 중에는 FAILED 없이 성공 요약을 저장한다', async () => {
            aiService.generateLinkAnalysis
                .mockRejectedValueOnce(new Error('first failure'))
                .mockRejectedValueOnce(new Error('second failure'))

            await dispatcher.dispatchAwaited(INPUT, ['SUMMARY'])
            expect(savedStatuses()).toEqual([])
            expect(publishRetry).toHaveBeenCalledTimes(1)

            await dispatcher.handleRetry(retryMessage)
            expect(savedStatuses()).toEqual(['PENDING'])
            expect(publishRetry).toHaveBeenCalledTimes(2)

            aiService.generateLinkAnalysis.mockImplementationOnce(() => {
                expect(savedStatuses()).toEqual(['PENDING', 'PENDING'])
                return Promise.resolve({
                    summary: '재시도 성공 요약',
                    tags: [],
                    needsReview: false,
                    reviewReason: null,
                })
            })
            await dispatcher.handleRetry(retryMessage)

            expect(savedStatuses()).toEqual(['PENDING', 'PENDING', 'SUCCESS'])
            expect(updatePatches).toContainEqual(
                expect.objectContaining({ aiSummary: '재시도 성공 요약' }),
            )
            expect(publishRetry).toHaveBeenCalledTimes(2)
        })

        it('시도 상한에 도달하기 전까지 PENDING을 유지하고 마지막 실패만 FAILED로 기록한다', async () => {
            aiService.generateLinkAnalysis.mockRejectedValue(
                new Error('provider unavailable'),
            )

            await dispatcher.dispatchAwaited(INPUT, ['SUMMARY'])
            for (
                let attempt = 2;
                attempt <= LINK_ANALYSIS_MAX_ATTEMPTS;
                attempt++
            ) {
                expect(savedStatuses()).not.toContain('FAILED')
                await dispatcher.handleRetry(retryMessage)
            }

            expect(savedStatuses()).toEqual([
                ...Array<string>(LINK_ANALYSIS_MAX_ATTEMPTS - 1).fill(
                    'PENDING',
                ),
                'FAILED',
            ])
            expect(publishRetry).toHaveBeenCalledTimes(
                LINK_ANALYSIS_MAX_ATTEMPTS - 1,
            )
        })
    })

    it('전체 작업에서 수집 정보와 이미지 색상을 저장한 뒤 AI와 임베딩을 실행한다', async () => {
        linkContentService.collect.mockResolvedValueOnce({
            title: '링크 제목',
            description: '링크 설명',
            content: '링크 본문',
            image: {
                url: 'https://example.com/thumbnail.png',
                source: 'og:image',
            },
        })
        aiService.generateLinkAnalysis.mockResolvedValueOnce({
            summary: '요약',
            tags: ['AI'],
            needsReview: false,
            reviewReason: null,
        })

        const results = await service.run(INPUT, LINK_ANALYSIS_TASKS)

        expect(results.every((result) => result.status === 'SUCCESS')).toBe(
            true,
        )
        expect(aiService.generateLinkAnalysis).toHaveBeenCalledTimes(1)
        expect(updatePatches).toContainEqual(
            expect.objectContaining({
                aiSummary: '요약',
                aiSummaryStatus: 'SUCCESS',
            }),
        )
        expect(linkRepository.replaceAiTags).toHaveBeenCalledWith(2, 1, [
            { name: 'AI', normalizedName: 'ai', sortOrder: 1 },
        ])
        expect(embeddingService.embedLink).toHaveBeenCalledWith(2, 1)
        expect(imageColorService.extractFromUrl).toHaveBeenCalledWith(
            'https://example.com/thumbnail.png',
        )
        expect(analysisMetadata).toEqual({
            version: 1,
            description: '링크 설명',
            images: [
                {
                    url: 'https://example.com/thumbnail.png',
                    source: 'og:image',
                    dominantColor: '#a0d4fc',
                },
            ],
        })
    })

    it('캡션이 description에만 있어도 DB 저장과 공통 AI 요약·태그를 실행한다', async () => {
        const caption = '여행지 소개\n\n주소와 방문 팁 #여행'
        linkContentService.collect.mockResolvedValueOnce({
            title: '여행지 소개',
            description: caption,
            content: null,
            image: null,
        })

        const results = await service.run(INPUT, ['CONTENT', 'SUMMARY', 'TAGS'])

        expect(findResult(results, 'CONTENT')?.status).toBe('SUCCESS')
        expect(findResult(results, 'SUMMARY')?.status).toBe('SUCCESS')
        expect(analysisMetadata?.description).toBe(caption)
        const expected = {
            userLinkId: INPUT.linkId,
            url: INPUT.url,
            title: '여행지 소개',
            description: caption,
            content: null,
        }
        expect(aiService.generateLinkAnalysis).toHaveBeenCalledWith(expected)
        expect(aiService.generateLinkAnalysis).toHaveBeenCalledTimes(1)
    })

    it('EMBEDDING만 재시도하면 링크 수집과 AI 호출을 건너뛴다', async () => {
        const results = await service.run(INPUT, ['EMBEDDING'])

        expect(linkContentService.collect).not.toHaveBeenCalled()
        expect(aiService.generateLinkAnalysis).not.toHaveBeenCalled()
        expect(results).toEqual([{ task: 'EMBEDDING', status: 'SUCCESS' }])
    })

    it('요약의 일시 실패는 RETRYABLE 결과로 반환하고 PENDING 상태를 유지한다', async () => {
        const error = new Error('summary failed')
        aiService.generateLinkAnalysis.mockRejectedValueOnce(error)

        const results = await service.run(INPUT, ['SUMMARY'])

        expect(findResult(results, 'SUMMARY')).toEqual({
            task: 'SUMMARY',
            status: 'FAILED',
            kind: 'RETRYABLE',
            error,
        })
        expect(updatePatches).toEqual([])
    })

    it('선행 작업이 일시 실패하면 오래된 데이터로 임베딩하지 않고 함께 재시도한다', async () => {
        const error = new Error('summary failed')
        aiService.generateLinkAnalysis.mockRejectedValueOnce(error)

        const results = await service.run(INPUT, LINK_ANALYSIS_TASKS)

        expect(findResult(results, 'SUMMARY')).toEqual(
            expect.objectContaining({ status: 'FAILED', kind: 'RETRYABLE' }),
        )
        expect(findResult(results, 'EMBEDDING')).toEqual(
            expect.objectContaining({ status: 'FAILED', kind: 'RETRYABLE' }),
        )
        expect(embeddingService.embedLink).not.toHaveBeenCalled()
    })

    it('선행 작업 재시도가 성공하면 저장을 마친 뒤 임베딩한다', async () => {
        embeddingService.embedLink.mockImplementationOnce(() => {
            expect(updatePatches).toContainEqual(
                expect.objectContaining({
                    aiSummary: '요약',
                    aiSummaryStatus: 'SUCCESS',
                }),
            )
            return Promise.resolve(true)
        })

        const results = await service.run(INPUT, ['SUMMARY', 'EMBEDDING'])

        expect(results).toEqual([
            { task: 'SUMMARY', status: 'SUCCESS' },
            { task: 'EMBEDDING', status: 'SUCCESS' },
        ])
        expect(embeddingService.embedLink).toHaveBeenCalledWith(2, 1)
    })

    it('선행 작업이 영구 실패하면 임베딩도 영구 실패로 남긴다', async () => {
        aiService.generateLinkAnalysis.mockRejectedValueOnce(
            new NotFoundException(),
        )

        const results = await service.run(INPUT, ['TAGS', 'EMBEDDING'])

        expect(findResult(results, 'TAGS')).toEqual(
            expect.objectContaining({ status: 'FAILED', kind: 'PERMANENT' }),
        )
        expect(findResult(results, 'EMBEDDING')).toEqual(
            expect.objectContaining({ status: 'FAILED', kind: 'PERMANENT' }),
        )
        expect(embeddingService.embedLink).not.toHaveBeenCalled()
    })

    it.each([
        ['네트워크 오류', new Error('collection failed')],
        ['크롤링 타임아웃', new BaseException(LINK_ERROR.PREVIEW_TIMEOUT)],
        ['원문 403', new BaseException(LINK_ERROR.PREVIEW_BAD_STATUS)],
    ])(
        '%s 발생 시 PENDING을 유지하고 실패한 작업을 재시도 대상으로 남긴다',
        async (_name, error) => {
            linkContentService.collect.mockRejectedValueOnce(error)

            const results = await service.run(INPUT, LINK_ANALYSIS_TASKS)

            expect(results).toEqual([
                { task: 'CONTENT', status: 'FAILED', kind: 'RETRYABLE', error },
                { task: 'SUMMARY', status: 'FAILED', kind: 'RETRYABLE', error },
                { task: 'TAGS', status: 'FAILED', kind: 'RETRYABLE', error },
                expect.objectContaining({
                    task: 'EMBEDDING',
                    status: 'FAILED',
                    kind: 'RETRYABLE',
                }),
            ])
            expect(aiService.generateLinkAnalysis).not.toHaveBeenCalled()
            expect(linkRepository.updateActive).not.toHaveBeenCalled()
            expect(embeddingService.embedLink).not.toHaveBeenCalled()
        },
    )

    it('영구적인 수집 실패는 PERMANENT로 반환해 dispatcher가 상태를 확정하게 한다', async () => {
        linkContentService.collect.mockRejectedValueOnce(
            new NotFoundException(),
        )

        const results = await service.run(INPUT, ['SUMMARY'])

        expect(findResult(results, 'SUMMARY')).toEqual(
            expect.objectContaining({ status: 'FAILED', kind: 'PERMANENT' }),
        )
        expect(updatePatches).toEqual([])
    })

    it('수집 실패 후 재시도가 성공하면 중간 FAILED 없이 SUCCESS로 바뀐다', async () => {
        linkContentService.collect.mockRejectedValueOnce(
            new BaseException(LINK_ERROR.PREVIEW_TIMEOUT),
        )

        await service.run(INPUT, ['SUMMARY'])
        await service.run(INPUT, ['SUMMARY'])

        expect(updatePatches).toEqual([
            expect.objectContaining({
                aiSummaryStatus: 'SUCCESS',
                aiSummary: '요약',
            }),
        ])
    })

    it('태그만 재시도하다 수집에 실패해도 기존 요약 상태를 변경하지 않는다', async () => {
        linkContentService.collect.mockRejectedValueOnce(
            new Error('collection failed'),
        )

        const results = await service.run(INPUT, ['TAGS', 'EMBEDDING'])

        expect(findResult(results, 'TAGS')).toEqual(
            expect.objectContaining({ status: 'FAILED', kind: 'RETRYABLE' }),
        )
        expect(linkRepository.updateActive).not.toHaveBeenCalled()
    })

    it('요약 저장 중 DB 오류가 나면 FAILED로 바꾸지 않고 재시도한다', async () => {
        const error = new Error('DB unavailable')
        linkRepository.updateActive.mockRejectedValueOnce(error)

        const results = await service.run(INPUT, ['SUMMARY'])

        expect(findResult(results, 'SUMMARY')).toEqual({
            task: 'SUMMARY',
            status: 'FAILED',
            kind: 'RETRYABLE',
            error,
        })
        expect(linkRepository.updateActive).toHaveBeenCalledTimes(1)
        expect(updatePatches).toEqual([])
    })

    it('4xx 태그 실패를 PERMANENT로 분류하고 요약 상태는 건드리지 않는다', async () => {
        aiService.generateLinkAnalysis.mockRejectedValueOnce(
            new NotFoundException(),
        )

        const results = await service.run(INPUT, ['TAGS'])

        expect(findResult(results, 'TAGS')).toEqual(
            expect.objectContaining({ status: 'FAILED', kind: 'PERMANENT' }),
        )
        expect(linkRepository.updateActive).not.toHaveBeenCalled()
    })

    it('AI 호출이 실패하면 요약과 태그가 같은 오류로 함께 실패한다', async () => {
        const error = new Error('analysis failed')
        aiService.generateLinkAnalysis.mockRejectedValueOnce(error)

        const results = await service.run(INPUT, ['SUMMARY', 'TAGS'])

        expect(aiService.generateLinkAnalysis).toHaveBeenCalledTimes(1)
        expect(results).toEqual([
            { task: 'SUMMARY', status: 'FAILED', kind: 'RETRYABLE', error },
            { task: 'TAGS', status: 'FAILED', kind: 'RETRYABLE', error },
        ])
        expect(updatePatches).toEqual([])
    })

    it('검토 대상 링크는 요약, 태그를 저장하되 상태를 NEEDS_REVIEW로 남긴다', async () => {
        aiService.generateLinkAnalysis.mockResolvedValueOnce({
            summary: '로그인이 필요한 페이지예요.',
            tags: ['기타'],
            needsReview: true,
            reviewReason: '로그인 안내 페이지만 수집되었습니다.',
        })

        const results = await service.run(INPUT, [
            'SUMMARY',
            'TAGS',
            'EMBEDDING',
        ])

        expect(results).toEqual([
            { task: 'SUMMARY', status: 'SUCCESS' },
            { task: 'TAGS', status: 'SUCCESS' },
            { task: 'EMBEDDING', status: 'SUCCESS' },
        ])
        expect(updatePatches).toEqual([
            expect.objectContaining({
                aiSummary: '로그인이 필요한 페이지예요.',
                aiSummaryStatus: 'NEEDS_REVIEW',
            }),
        ])
        expect(linkRepository.replaceAiTags).toHaveBeenCalledWith(2, 1, [
            { name: '기타', normalizedName: '기타', sortOrder: 1 },
        ])
        expect(loggerWarnSpy).toHaveBeenCalledWith(
            expect.stringContaining('로그인 안내 페이지만 수집되었습니다.'),
        )
    })

    it('태그 저장이 실패해도 같은 호출로 생성된 요약은 저장된다', async () => {
        const error = new Error('tags insert failed')
        aiService.generateLinkAnalysis.mockResolvedValueOnce({
            summary: '요약',
            tags: ['AI'],
            needsReview: false,
            reviewReason: null,
        })
        linkRepository.replaceAiTags.mockRejectedValueOnce(error)

        const results = await service.run(INPUT, ['SUMMARY', 'TAGS'])

        expect(results).toEqual([
            { task: 'SUMMARY', status: 'SUCCESS' },
            { task: 'TAGS', status: 'FAILED', kind: 'RETRYABLE', error },
        ])
        expect(updatePatches).toEqual([
            expect.objectContaining({ aiSummaryStatus: 'SUCCESS' }),
        ])
    })

    it('수집 결과와 생성된 태그가 없으면 SKIPPED로 남긴다', async () => {
        const results = await service.run(INPUT, ['CONTENT', 'TAGS'])

        expect(findResult(results, 'CONTENT')).toEqual(
            expect.objectContaining({ status: 'SKIPPED' }),
        )
        expect(findResult(results, 'TAGS')).toEqual(
            expect.objectContaining({ status: 'SKIPPED' }),
        )
    })

    it('TinyFish 본문 수집이 불가능하면 URL만으로 AI를 실행하지 않는다', async () => {
        linkContentService.collect.mockResolvedValueOnce({
            title: '제목만 수집됨',
            description: null,
            content: null,
            image: null,
            analysisUnavailableReason: 'TinyFish URL 수집 불가: bot_blocked',
        })

        const results = await service.run(INPUT, ['SUMMARY', 'TAGS'])

        expect(results).toEqual([
            {
                task: 'SUMMARY',
                status: 'SKIPPED',
                reason: 'TinyFish URL 수집 불가: bot_blocked',
            },
            {
                task: 'TAGS',
                status: 'SKIPPED',
                reason: 'TinyFish URL 수집 불가: bot_blocked',
            },
        ])
        expect(linkRepository.updateActive).toHaveBeenCalledWith(
            INPUT.userId,
            INPUT.linkId,
            expect.objectContaining({ aiSummaryStatus: 'FAILED' }),
        )
        expect(aiService.generateLinkAnalysis).not.toHaveBeenCalled()
    })

    it('수집 불가 요약의 FAILED 상태 저장 실패는 재시도 대상으로 남긴다', async () => {
        const error = new Error('status update failed')
        linkContentService.collect.mockResolvedValueOnce({
            title: null,
            description: null,
            content: null,
            image: null,
            analysisUnavailableReason: 'TinyFish URL 수집 불가: bot_blocked',
        })
        linkRepository.updateActive.mockRejectedValueOnce(error)

        const results = await service.run(INPUT, ['SUMMARY'])

        expect(results).toEqual([
            {
                task: 'SUMMARY',
                status: 'FAILED',
                kind: 'RETRYABLE',
                error,
            },
        ])
    })

    it('임베딩 원본 변경은 EMBEDDING만 재시도 대상으로 남긴다', async () => {
        const error = new Error('임베딩 원본이 변경되었습니다.')
        embeddingService.embedLink.mockRejectedValueOnce(error)

        expect(await service.run(INPUT, ['EMBEDDING'])).toEqual([
            { task: 'EMBEDDING', status: 'FAILED', kind: 'RETRYABLE', error },
        ])
        expect(linkContentService.collect).not.toHaveBeenCalled()
        expect(aiService.generateLinkAnalysis).not.toHaveBeenCalled()
    })

    it('임베딩할 활성 링크 내용이 없으면 SKIPPED로 남긴다', async () => {
        embeddingService.embedLink.mockResolvedValueOnce(false)

        const results = await service.run(INPUT, ['EMBEDDING'])

        expect(findResult(results, 'EMBEDDING')).toEqual(
            expect.objectContaining({ status: 'SKIPPED' }),
        )
    })

    // 갱신으로 제목이 바뀌면 임베딩도 새 제목 기준으로 다시 만들어야 검색 순위가 어긋나지 않는다.
    it('갱신이 제목을 바꾸면 저장을 마친 뒤 임베딩을 다시 만든다', async () => {
        linkContentService.collect.mockResolvedValueOnce({
            title: '바뀐 제목',
            description: null,
            content: null,
            image: null,
        })

        const results = await service.run(INPUT, ['CONTENT', 'EMBEDDING'])

        expect(findResult(results, 'CONTENT')?.status).toBe('SUCCESS')
        expect(findResult(results, 'EMBEDDING')?.status).toBe('SUCCESS')
        expect(updatePatches[0].title).toBe('바뀐 제목')
        // 재수집은 수집 제목만 갱신하며 동시에 설정된 사용자 제목에는 쓰지 않는다.
        expect(updatePatches.every((patch) => !('customTitle' in patch))).toBe(
            true,
        )
        // 제목이 저장된 뒤에 임베딩이 돌아야 새 제목이 벡터에 반영된다.
        expect(embeddingService.embedLink).toHaveBeenCalledWith(
            INPUT.userId,
            INPUT.linkId,
        )
    })

    it.each(['재수집 제목', null])(
        '재수집과 원문 삭제 모두 사용자 지정 제목을 보존한다',
        async (title) => {
            const stored = { title: '기존 수집 제목', customTitle: '내 제목' }
            linkRepository.updateActive.mockImplementation(
                (_userId, _linkId, patch) => {
                    Object.assign(stored, patch)
                    return Promise.resolve(undefined)
                },
            )
            linkContentService.collect.mockResolvedValueOnce({
                title,
                description: null,
                content: null,
                image: null,
                authoritative: true,
            })

            await service.run(INPUT, ['CONTENT'])

            expect(stored).toMatchObject({ title, customTitle: '내 제목' })
        },
    )

    // YouTube 30일 정책: 사라진 영상의 저장 데이터는 갱신이 아니라 삭제로 반영해야 한다.
    it('공식 API가 영상 부재를 확인하면 저장된 제목·설명·썸네일을 지운다', async () => {
        analysisMetadata = {
            version: 1,
            description: '옛 설명',
            images: [{ url: 'https://i.ytimg.com/vi/abc/high.jpg' }],
        }
        linkContentService.collect.mockResolvedValueOnce({
            title: null,
            description: null,
            content: null,
            image: null,
            authoritative: true,
        })

        const results = await service.run(INPUT, ['CONTENT'])

        expect(findResult(results, 'CONTENT')?.status).toBe('SUCCESS')
        const patch = updatePatches[0]
        expect(patch.title).toBeNull()
        expect(patch.metadata).toEqual({ version: 1 })
        // 지울 데이터도 갱신할 원본도 없으니 48시간마다 재수집하지 않는다.
        expect(patch.contentRefreshDueAt).toBeNull()
    })

    it('공식 API가 설명을 비우면 저장된 설명도 지운다', async () => {
        analysisMetadata = { version: 1, description: '옛 설명' }
        linkContentService.collect.mockResolvedValueOnce({
            title: '남아 있는 제목',
            description: null,
            content: null,
            image: null,
            authoritative: true,
        })

        await service.run(INPUT, ['CONTENT'])

        const patch = updatePatches[0]
        expect(patch.title).toBe('남아 있는 제목')
        expect(patch.metadata).toEqual({ version: 1 })
    })

    // 스크래핑 경로는 부재와 수집 실패를 구분할 수 없으므로 기존 값을 지키던 동작 유지.
    it('권위 없는 수집에서 설명이 비면 기존 설명을 유지한다', async () => {
        analysisMetadata = { version: 1, description: '옛 설명' }
        linkContentService.collect.mockResolvedValueOnce({
            title: '새 제목',
            description: null,
            content: null,
            image: null,
        })

        await service.run(INPUT, ['CONTENT'])

        expect(updatePatches[0].metadata).toBeUndefined()
    })

    it('이미지 색상 추출 실패는 CONTENT 작업 실패로 전파하지 않는다', async () => {
        imageColorService.extractFromUrl.mockRejectedValueOnce(
            new Error('color failed'),
        )
        linkContentService.collect.mockResolvedValueOnce({
            title: null,
            description: null,
            content: null,
            image: {
                url: 'https://example.com/thumbnail.png',
                source: 'og:image',
            },
        })

        const results = await service.run(INPUT, ['CONTENT'])

        expect(results).toEqual([{ task: 'CONTENT', status: 'SUCCESS' }])
        expect(loggerWarnSpy).toHaveBeenCalled()
    })
})
