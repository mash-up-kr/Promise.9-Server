import { setTimeout as sleep } from 'node:timers/promises'

import {
    Injectable,
    Logger,
    OnModuleDestroy,
    OnModuleInit,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import {
    DeleteMessageCommand,
    ReceiveMessageCommand,
} from '@aws-sdk/client-sqs'
import { z } from 'zod'

import { ValidatedEnvironment } from '../../config/environment'
import { SqsService } from '../../infrastructure/sqs/sqs.service'

import { DailyBatchService } from './daily-batch.service'

const dailyMessage = z.object({
    jobType: z.literal('DAILY_BATCH'),
    scheduledAt: z.iso.datetime(),
})

@Injectable()
export class DailyBatchConsumer implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(DailyBatchConsumer.name)
    private readonly abort = new AbortController()
    private task?: Promise<void>

    constructor(
        private readonly config: ConfigService<ValidatedEnvironment, true>,
        private readonly sqs: SqsService,
        private readonly batch: DailyBatchService,
    ) {}

    onModuleInit() {
        const queueUrl = this.config.get('SQS_DAILY_BATCH_QUEUE_URL', {
            infer: true,
        })
        if (!this.config.get('SQS_CONSUMER_ENABLED', { infer: true })) return
        if (!queueUrl) {
            this.logger.warn(
                'SQS_DAILY_BATCH_QUEUE_URL이 없어 일일 배치 consumer를 시작하지 않습니다.',
            )
            return
        }
        this.task = this.poll(queueUrl)
    }

    async onModuleDestroy() {
        this.abort.abort()
        await this.task
    }

    private async poll(queueUrl: string) {
        const signal = this.abort.signal
        const request = new ReceiveMessageCommand({
            MessageSystemAttributeNames: ['ApproximateReceiveCount'],
            QueueUrl: queueUrl,
            MaxNumberOfMessages: 1,
            WaitTimeSeconds: this.config.get('SQS_WAIT_TIME_SECONDS', {
                infer: true,
            }),
        })
        while (!signal.aborted) {
            let stage = 'receive'
            let messageId: string | undefined
            let receiveCount: string | undefined
            let scheduledAt: string | undefined
            try {
                const response = await this.sqs.receive(request, signal)
                const message = response.Messages?.[0]
                if (!message) continue
                messageId = message.MessageId
                receiveCount = message.Attributes?.ApproximateReceiveCount
                stage = 'validate'
                if (!message.Body || !message.ReceiptHandle) {
                    throw new Error('InvalidMessage')
                }
                scheduledAt = dailyMessage.parse(
                    JSON.parse(message.Body),
                ).scheduledAt
                stage = 'run'
                const deletedCount = await this.batch.run(new Date(scheduledAt))
                this.logger.log(
                    `일일 배치 완료 scheduledAt=${scheduledAt} deletedCount=${deletedCount}`,
                )
                stage = 'acknowledge'
                await this.sqs.delete(
                    new DeleteMessageCommand({
                        QueueUrl: queueUrl,
                        ReceiptHandle: message.ReceiptHandle,
                    }),
                )
            } catch (error: unknown) {
                if (signal.aborted) return
                // 메시지 본문이나 DB 쿼리 인자를 로그에 남기지 않는다.
                const cause =
                    error instanceof Error && error.cause instanceof Error
                        ? error.cause
                        : error
                const code =
                    cause instanceof Error &&
                    'code' in cause &&
                    typeof cause.code === 'string'
                        ? cause.code
                        : 'unknown'
                this.logger.error(
                    `일일 배치 실패 stage=${stage} messageId=${messageId ?? 'unknown'} scheduledAt=${scheduledAt ?? 'unknown'} receiveCount=${receiveCount ?? 'unknown'} error=${error instanceof Error ? error.name : 'unknown'} code=${code}`,
                )
                await sleep(5000, undefined, { signal }).catch(() => undefined)
            }
        }
    }
}
