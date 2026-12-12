import { Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { ValidatedEnvironment } from '../../config/environment'
import { SqsService } from '../../infrastructure/sqs/sqs.service'

import { DailyBatchConsumer } from './daily-batch.consumer'
import { DailyBatchService } from './daily-batch.service'

const queueUrl = 'https://example.org/daily'
const scheduledAt = '2024-02-01T15:00:00Z'

function setup(body: object) {
    const config = new ConfigService<ValidatedEnvironment, true>({
        SQS_DAILY_BATCH_QUEUE_URL: queueUrl,
        SQS_CONSUMER_ENABLED: true,
        SQS_WAIT_TIME_SECONDS: 20,
    })
    const sqs = {
        receive: jest.fn().mockResolvedValue({
            Messages: [
                { Body: JSON.stringify(body), ReceiptHandle: 'receipt' },
            ],
        }),
        delete: jest.fn().mockResolvedValue({}),
    }
    const batch = { run: jest.fn().mockResolvedValue(0) }
    const consumer = new DailyBatchConsumer(
        config,
        sqs as unknown as SqsService,
        batch as unknown as DailyBatchService,
    )
    return { consumer, sqs, batch }
}

describe('DailyBatchConsumer', () => {
    it('예약 시각을 전달하고 처리 완료 후에만 메시지를 삭제한다', async () => {
        const { consumer, sqs, batch } = setup({
            jobType: 'DAILY_BATCH',
            scheduledAt,
        })
        batch.run.mockImplementation(() => {
            expect(sqs.delete).not.toHaveBeenCalled()
            return 1
        })
        consumer.onModuleInit()
        await consumer.onModuleDestroy()
        expect(batch.run).toHaveBeenCalledWith(new Date(scheduledAt))
        expect(sqs.delete).toHaveBeenCalledWith(
            expect.objectContaining({
                input: { QueueUrl: queueUrl, ReceiptHandle: 'receipt' },
            }),
        )
    })

    it('배치 실패 시 메시지를 남기고 쿼리 인자 없이 오류 코드를 기록한다', async () => {
        const { consumer, sqs, batch } = setup({
            jobType: 'DAILY_BATCH',
            scheduledAt,
        })
        const cause = Object.assign(new Error('private details'), {
            code: '23505',
        })
        batch.run.mockRejectedValueOnce(new Error('private query', { cause }))
        const log = jest.spyOn(Logger.prototype, 'error').mockImplementation()
        try {
            consumer.onModuleInit()
            await new Promise<void>((resolve) => setImmediate(resolve))
            expect(batch.run).toHaveBeenCalledTimes(1)
            expect(sqs.delete).not.toHaveBeenCalled()
            expect(log).toHaveBeenCalledWith(
                expect.stringContaining('stage=run'),
            )
            expect(log).toHaveBeenCalledWith(
                expect.stringContaining('code=23505'),
            )
            expect(log.mock.calls.flat().join(' ')).not.toContain('private')
        } finally {
            await consumer.onModuleDestroy()
            log.mockRestore()
        }
    })

    it('다른 종류의 메시지로는 배치를 실행하지 않는다', async () => {
        const { consumer, sqs, batch } = setup({
            jobType: 'OTHER',
            scheduledAt,
        })
        consumer.onModuleInit()
        await consumer.onModuleDestroy()
        expect(batch.run).not.toHaveBeenCalled()
        expect(sqs.delete).not.toHaveBeenCalled()
    })
})
