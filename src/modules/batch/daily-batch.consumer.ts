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
    Message,
    ReceiveMessageCommand,
} from '@aws-sdk/client-sqs'
import { z } from 'zod'

import { ValidatedEnvironment } from '../../config/environment'
import { SqsService } from '../../infrastructure/sqs/sqs.service'

import { DailyBatchService } from './daily-batch.service'

const RETRY_DELAY_MS = 5_000

const dailyBatchMessageSchema = z.object({
    jobType: z.literal('DAILY_BATCH'),
    scheduledAt: z.iso.datetime(),
})

@Injectable()
export class DailyBatchConsumer implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(DailyBatchConsumer.name)
    private readonly abortController = new AbortController()
    private consumerTask?: Promise<void>

    constructor(
        private readonly config: ConfigService<ValidatedEnvironment, true>,
        private readonly sqsService: SqsService,
        private readonly dailyBatchService: DailyBatchService,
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
        this.consumerTask = this.poll(queueUrl)
    }

    async onModuleDestroy() {
        this.abortController.abort()
        await this.consumerTask
    }

    private async poll(queueUrl: string) {
        const signal = this.abortController.signal
        const request = new ReceiveMessageCommand({
            MessageSystemAttributeNames: ['ApproximateReceiveCount'],
            QueueUrl: queueUrl,
            MaxNumberOfMessages: 1,
            WaitTimeSeconds: this.config.get('SQS_WAIT_TIME_SECONDS', {
                infer: true,
            }),
        })
        while (!signal.aborted) {
            try {
                const response = await this.sqsService.receive(request, signal)
                const message = response.Messages?.[0]
                if (message) await this.processMessage(queueUrl, message)
            } catch (error) {
                await this.handleFailure(error, 'receive')
            }
        }
    }

    private async processMessage(queueUrl: string, message: Message) {
        let stage = 'validate'
        let scheduledAt: string | undefined
        try {
            if (!message.Body || !message.ReceiptHandle) {
                throw new Error('InvalidMessage')
            }
            scheduledAt = dailyBatchMessageSchema.parse(
                JSON.parse(message.Body),
            ).scheduledAt

            stage = 'run'
            const deletedCount = await this.dailyBatchService.run(
                new Date(scheduledAt),
            )
            this.logger.log(
                `일일 배치 완료 scheduledAt=${scheduledAt} deletedCount=${deletedCount}`,
            )

            stage = 'acknowledge'
            await this.sqsService.delete(
                new DeleteMessageCommand({
                    QueueUrl: queueUrl,
                    ReceiptHandle: message.ReceiptHandle,
                }),
            )
        } catch (error) {
            await this.handleFailure(error, stage, message, scheduledAt)
        }
    }

    private async handleFailure(
        error: unknown,
        stage: string,
        message?: Message,
        scheduledAt?: string,
    ) {
        const signal = this.abortController.signal
        if (signal.aborted) return

        // 메시지 본문이나 DB 쿼리 인자를 로그에 남기지 않는다.
        const errorName = error instanceof Error ? error.name : 'unknown'
        const receiveCount = message?.Attributes?.ApproximateReceiveCount
        this.logger.error(
            `일일 배치 실패 stage=${stage} messageId=${message?.MessageId ?? 'unknown'} scheduledAt=${scheduledAt ?? 'unknown'} receiveCount=${receiveCount ?? 'unknown'} error=${errorName} code=${getErrorCode(error)}`,
        )
        await sleep(RETRY_DELAY_MS, undefined, { signal }).catch(
            () => undefined,
        )
    }
}

function getErrorCode(error: unknown): string {
    const cause =
        error instanceof Error && error.cause instanceof Error
            ? error.cause
            : error
    if (
        cause instanceof Error &&
        'code' in cause &&
        typeof cause.code === 'string'
    ) {
        return cause.code
    }
    return 'unknown'
}
