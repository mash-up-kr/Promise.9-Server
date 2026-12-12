import {
    aws_iam as iam,
    aws_scheduler as scheduler,
    aws_sqs as sqs,
    CfnOutput,
    Duration,
    RemovalPolicy,
    Stack,
    StackProps,
} from 'aws-cdk-lib'
import { Construct } from 'constructs'

import { EMAIL_DOMAIN, RUNTIME_USER_NAME } from './constants'

// 링크 분석 재시도 큐. 애플리케이션의 SQS_LINK_ANALYSIS_QUEUE_URL이 이 큐를 가리킨다.
const QUEUE_NAME = 'promise9-link-analysis'
// 시도 횟수는 코드의 LINK_ANALYSIS_MAX_ATTEMPTS가 제어하므로, redrive는 파싱 실패와
// 발행 실패처럼 처리 자체가 불가능한 메시지만 걸러내는 안전망 역할이다.
const MAX_RECEIVE_COUNT = 3
// 애플리케이션의 SQS_VISIBILITY_TIMEOUT_SECONDS 기본값과 같은 값으로 맞춘다.
const VISIBILITY_TIMEOUT = Duration.seconds(300)
const RETENTION_PERIOD = Duration.days(4)
// 빈 큐를 반복 호출하지 않도록 long polling 상한을 쓴다.
const RECEIVE_WAIT_TIME = Duration.seconds(20)

// 메시지에 사용자 링크 URL이 담기므로 저장 암호화와 HTTPS 전송을 기본값에 맡기지 않는다.
// SQS 관리형 키를 쓰면 KMS 비용 없이 저장 암호화를 켤 수 있다.
const QUEUE_SECURITY_OPTIONS = {
    encryption: sqs.QueueEncryption.SQS_MANAGED,
    enforceSSL: true,
} as const

// 링크 분석 재시도와 일일 배치의 큐, 스케줄, 런타임 권한을 관리한다.
export class QueueStack extends Stack {
    constructor(scope: Construct, id: string, props?: StackProps) {
        super(scope, id, props)

        const { queue: production } = this.createQueuePair(
            'Production',
            QUEUE_NAME,
            VISIBILITY_TIMEOUT,
        )

        const { queue: daily, deadLetterQueue } = this.createQueuePair(
            'DailyBatch',
            'promise9-daily-batch',
            Duration.minutes(15),
        )
        this.createDailyBatchSchedule(daily, deadLetterQueue)
        this.grantRuntimeAccess(production, daily)
        new CfnOutput(this, 'DailyBatchQueueUrl', {
            value: daily.queueUrl,
            description:
                'production 배포의 SQS_DAILY_BATCH_QUEUE_URL에 넣을 값',
        })

        new CfnOutput(this, 'ProductionQueueUrl', {
            value: production.queueUrl,
            description:
                'production 배포의 SQS_LINK_ANALYSIS_QUEUE_URL에 넣을 값',
        })
    }

    // 큐와 DLQ를 한 쌍으로 만든다. 스택을 지워도 남은 메시지가 사라지지 않도록 보존한다.
    private createQueuePair(
        idPrefix: string,
        queueName: string,
        visibilityTimeout: Duration,
    ) {
        const deadLetterQueue = new sqs.Queue(this, `${idPrefix}DeadLetter`, {
            queueName: `${queueName}-dlq`,
            retentionPeriod: Duration.days(14),
            ...QUEUE_SECURITY_OPTIONS,
            removalPolicy: RemovalPolicy.RETAIN,
        })

        const queue = new sqs.Queue(this, `${idPrefix}Queue`, {
            queueName,
            visibilityTimeout,
            retentionPeriod: RETENTION_PERIOD,
            receiveMessageWaitTime: RECEIVE_WAIT_TIME,
            deadLetterQueue: {
                queue: deadLetterQueue,
                maxReceiveCount: MAX_RECEIVE_COUNT,
            },
            ...QUEUE_SECURITY_OPTIONS,
            removalPolicy: RemovalPolicy.RETAIN,
        })

        return { queue, deadLetterQueue }
    }

    private createDailyBatchSchedule(
        queue: sqs.Queue,
        deadLetter: sqs.Queue,
    ): void {
        const role = new iam.Role(this, 'DailyBatchSchedulerRole', {
            assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com', {
                conditions: {
                    StringEquals: { 'aws:SourceAccount': this.account },
                },
            }),
        })
        role.addToPolicy(
            new iam.PolicyStatement({
                actions: ['sqs:SendMessage'],
                resources: [queue.queueArn, deadLetter.queueArn],
            }),
        )
        new scheduler.CfnSchedule(this, 'DailyBatchSchedule', {
            name: 'promise9-daily-batch',
            scheduleExpression: 'cron(0 0 * * ? *)',
            scheduleExpressionTimezone: 'Asia/Seoul',
            flexibleTimeWindow: { mode: 'OFF' },
            target: {
                arn: queue.queueArn,
                roleArn: role.roleArn,
                input: JSON.stringify({
                    jobType: 'DAILY_BATCH',
                    scheduledAt: '<aws.scheduler.scheduled-time>',
                }),
                deadLetterConfig: { arn: deadLetter.queueArn },
            },
        })
    }

    // 액세스 키는 CloudFormation에 남기지 않기 위해 CDK에서 만들지 않는다.
    // 콘솔에서 발급해 GitHub Secrets(AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY)에 넣는다.
    private grantRuntimeAccess(queue: sqs.Queue, daily: sqs.Queue): void {
        const runtimeUser = new iam.User(this, 'AppRuntimeUser', {
            userName: RUNTIME_USER_NAME,
        })

        runtimeUser.addToPolicy(
            new iam.PolicyStatement({
                actions: [
                    'sqs:SendMessage',
                    'sqs:ReceiveMessage',
                    'sqs:DeleteMessage',
                ],
                resources: [queue.queueArn],
            }),
        )

        runtimeUser.addToPolicy(
            new iam.PolicyStatement({
                actions: ['sqs:ReceiveMessage', 'sqs:DeleteMessage'],
                resources: [daily.queueArn],
            }),
        )

        // 기존 IAM 사용자의 logical ID를 유지한다. SES identity는 EmailStack이 관리하며,
        // ARN을 구성해 권한 선적용 시 EmailStack의 이전 사용자 삭제가 함께 실행되지 않게 한다.
        runtimeUser.addToPolicy(
            new iam.PolicyStatement({
                actions: ['ses:SendEmail', 'ses:SendBulkEmail'],
                resources: [
                    this.formatArn({
                        service: 'ses',
                        resource: 'identity',
                        resourceName: EMAIL_DOMAIN,
                    }),
                ],
            }),
        )
    }
}
