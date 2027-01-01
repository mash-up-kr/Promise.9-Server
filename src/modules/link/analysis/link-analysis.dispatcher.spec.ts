import { Logger } from '@nestjs/common'

import { LINK_ANALYSIS_MAX_ATTEMPTS } from './link-analysis.constant'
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

function failed(
    task: LinkAnalysisTask,
    kind: 'RETRYABLE' | 'PERMANENT' = 'RETRYABLE',
): LinkAnalysisTaskResult {
    return { task, status: 'FAILED', kind, error: new Error(`${task} failed`) }
}

function succeeded(task: LinkAnalysisTask): LinkAnalysisTaskResult {
    return { task, status: 'SUCCESS' }
}

describe('LinkAnalysisDispatcher', () => {
    let runner: jest.Mocked<
        Pick<
            LinkAnalysisService,
            'run' | 'markSummaryPending' | 'markSummaryFailed'
        >
    >
    let queuePublisher: jest.Mocked<
        Pick<LinkAnalysisQueuePublisher, 'publishRetry'>
    >
    let dispatcher: LinkAnalysisDispatcher
    let loggerErrorSpy: jest.SpyInstance
    let loggerLogSpy: jest.SpyInstance

    beforeEach(() => {
        runner = {
            run: jest.fn().mockResolvedValue([]),
            markSummaryPending: jest.fn().mockResolvedValue(undefined),
            markSummaryFailed: jest.fn().mockResolvedValue(undefined),
        }
        queuePublisher = {
            publishRetry: jest.fn().mockResolvedValue(undefined),
        }
        loggerErrorSpy = jest
            .spyOn(Logger.prototype, 'error')
            .mockImplementation()
        loggerLogSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()

        dispatcher = new LinkAnalysisDispatcher(
            runner as unknown as LinkAnalysisService,
            queuePublisher as unknown as LinkAnalysisQueuePublisher,
        )
    })

    afterEach(() => {
        loggerErrorSpy.mockRestore()
        loggerLogSpy.mockRestore()
    })

    describe('dispatch', () => {
        it('전체 작업을 인라인 실행하고 즉시 반환한다', async () => {
            dispatcher.dispatch(INPUT)

            expect(runner.run).toHaveBeenCalledWith(INPUT, [
                'CONTENT',
                'SUMMARY',
                'TAGS',
                'EMBEDDING',
            ])

            await dispatcher.onModuleDestroy()

            expect(queuePublisher.publishRetry).not.toHaveBeenCalled()
        })

        it('인라인 실행이 모두 성공하면 큐를 쓰지 않는다', async () => {
            runner.run.mockResolvedValueOnce([
                succeeded('CONTENT'),
                succeeded('SUMMARY'),
                succeeded('TAGS'),
                succeeded('EMBEDDING'),
            ])

            dispatcher.dispatch(INPUT)
            await dispatcher.onModuleDestroy()

            expect(queuePublisher.publishRetry).not.toHaveBeenCalled()
        })

        it('실패한 작업만 담아 재시도를 예약한다', async () => {
            runner.run.mockResolvedValueOnce([
                succeeded('CONTENT'),
                succeeded('SUMMARY'),
                failed('TAGS'),
                failed('EMBEDDING'),
            ])

            dispatcher.dispatch(INPUT)
            await dispatcher.onModuleDestroy()

            expect(queuePublisher.publishRetry).toHaveBeenCalledWith({
                version: 2,
                linkId: 1,
                userId: 2,
                url: 'https://example.com/article',
                tasks: ['TAGS', 'EMBEDDING'],
                attempt: 2,
            })
        })

        it('PERMANENT 실패는 큐에 넣지 않는다', async () => {
            runner.run.mockResolvedValueOnce([
                failed('TAGS', 'PERMANENT'),
                succeeded('SUMMARY'),
            ])

            dispatcher.dispatch(INPUT)
            await dispatcher.onModuleDestroy()

            expect(queuePublisher.publishRetry).not.toHaveBeenCalled()
            expect(runner.markSummaryFailed).not.toHaveBeenCalled()
        })

        it('요약의 일시 실패는 FAILED를 기록하지 않고 재시도를 예약한다', async () => {
            runner.run.mockResolvedValueOnce([failed('SUMMARY')])

            await dispatcher.dispatchAwaited(INPUT, ['SUMMARY'])

            expect(runner.markSummaryFailed).not.toHaveBeenCalled()
            expect(queuePublisher.publishRetry).toHaveBeenCalledWith(
                expect.objectContaining({ tasks: ['SUMMARY'], attempt: 2 }),
            )
        })

        it('요약의 영구 실패는 즉시 FAILED로 확정한다', async () => {
            runner.run.mockResolvedValueOnce([failed('SUMMARY', 'PERMANENT')])

            await dispatcher.dispatchAwaited(INPUT, ['SUMMARY'])

            expect(runner.markSummaryFailed).toHaveBeenCalledWith(INPUT)
            expect(queuePublisher.publishRetry).not.toHaveBeenCalled()
        })

        it('발행 실패는 로그로 흡수해 저장 요청을 깨뜨리지 않는다', async () => {
            runner.run.mockResolvedValueOnce([failed('SUMMARY')])
            queuePublisher.publishRetry.mockRejectedValueOnce(
                new Error('publish failed'),
            )

            expect(() => dispatcher.dispatch(INPUT)).not.toThrow()
            await dispatcher.onModuleDestroy()

            expect(runner.markSummaryFailed).toHaveBeenCalledWith(INPUT)
            expect(loggerErrorSpy).toHaveBeenCalledWith(
                expect.stringContaining('인라인 실행이 중단되었습니다'),
                expect.anything(),
            )
        })

        it('태그 재시도 발행 실패는 성공한 요약 상태를 변경하지 않는다', async () => {
            runner.run.mockResolvedValueOnce([
                succeeded('SUMMARY'),
                failed('TAGS'),
            ])
            queuePublisher.publishRetry.mockRejectedValueOnce(
                new Error('publish failed'),
            )

            await dispatcher.dispatchAwaited(INPUT)

            expect(runner.markSummaryFailed).not.toHaveBeenCalled()
        })

        it('tasks를 지정하면 그 작업만 인라인 실행한다', async () => {
            dispatcher.dispatch(INPUT, ['EMBEDDING'])
            await dispatcher.onModuleDestroy()

            expect(runner.run).toHaveBeenCalledWith(INPUT, ['EMBEDDING'])
        })
    })

    describe('handleRetry', () => {
        const message: LinkAnalysisRetryMessage = {
            version: 2,
            linkId: 1,
            userId: 2,
            url: 'https://example.com/article',
            tasks: ['SUMMARY', 'TAGS'],
            attempt: 2,
        }

        it('메시지에 담긴 작업만 실행한다', async () => {
            runner.run.mockImplementationOnce(() => {
                expect(runner.markSummaryPending).toHaveBeenCalledWith(message)
                return Promise.resolve([])
            })
            await dispatcher.handleRetry(message)

            expect(runner.run).toHaveBeenCalledWith(message, [
                'SUMMARY',
                'TAGS',
            ])
        })

        it('부분 실패는 남은 작업만 다시 발행해 성공한 작업을 재실행하지 않는다', async () => {
            runner.run.mockResolvedValueOnce([
                succeeded('SUMMARY'),
                failed('TAGS'),
            ])

            await dispatcher.handleRetry(message)

            expect(queuePublisher.publishRetry).toHaveBeenCalledWith(
                expect.objectContaining({ tasks: ['TAGS'], attempt: 3 }),
            )
            expect(runner.markSummaryFailed).not.toHaveBeenCalled()
        })

        it('요약 재시도가 다시 일시 실패해도 FAILED로 바꾸지 않는다', async () => {
            runner.run.mockResolvedValueOnce([failed('SUMMARY')])

            await dispatcher.handleRetry(message)

            expect(runner.markSummaryFailed).not.toHaveBeenCalled()
            expect(queuePublisher.publishRetry).toHaveBeenCalledWith(
                expect.objectContaining({ tasks: ['SUMMARY'], attempt: 3 }),
            )
        })

        it('태그만 재시도하면 요약을 PENDING으로 되돌리지 않는다', async () => {
            await dispatcher.handleRetry({ ...message, tasks: ['TAGS'] })

            expect(runner.markSummaryPending).not.toHaveBeenCalled()
        })

        it('발행이 실패하면 예외를 던져 메시지가 삭제되지 않게 한다', async () => {
            runner.run.mockResolvedValueOnce([failed('SUMMARY')])
            queuePublisher.publishRetry.mockRejectedValueOnce(
                new Error('publish failed'),
            )

            await expect(dispatcher.handleRetry(message)).rejects.toThrow(
                'publish failed',
            )
            expect(runner.markSummaryFailed).not.toHaveBeenCalled()
        })

        it('시도 상한에 도달하면 요약을 FAILED로 확정하고 재발행을 멈춘다', async () => {
            runner.run.mockResolvedValueOnce([failed('SUMMARY')])

            await dispatcher.handleRetry({
                ...message,
                attempt: LINK_ANALYSIS_MAX_ATTEMPTS,
            })

            expect(queuePublisher.publishRetry).not.toHaveBeenCalled()
            expect(runner.markSummaryFailed).toHaveBeenCalledWith(
                expect.objectContaining({
                    attempt: LINK_ANALYSIS_MAX_ATTEMPTS,
                }),
            )
            expect(loggerErrorSpy).toHaveBeenCalledWith(
                expect.stringContaining('재시도 상한을 초과했습니다'),
            )
        })

        it('최종 실패 상태 저장에 실패하면 예외를 던져 메시지를 유지한다', async () => {
            runner.run.mockResolvedValueOnce([failed('SUMMARY', 'PERMANENT')])
            runner.markSummaryFailed.mockRejectedValueOnce(
                new Error('DB unavailable'),
            )

            await expect(dispatcher.handleRetry(message)).rejects.toThrow(
                'DB unavailable',
            )
            expect(queuePublisher.publishRetry).not.toHaveBeenCalled()
        })
    })
})
