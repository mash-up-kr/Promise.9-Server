import { it } from 'node:test'

import { App } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'

import { QueueStack } from '../lib/queue-stack'

void it('한국 자정의 예약 시각을 일일 배치 전용 큐로 보낸다', () => {
    const template = Template.fromStack(new QueueStack(new App(), 'QueueTest'))
    const queue = template.getResourceId('AWS::SQS::Queue', {
        Properties: {
            QueueName: 'promise9-daily-batch',
            RedrivePolicy: Match.objectLike({ maxReceiveCount: 3 }),
        },
    })
    template.hasResourceProperties('AWS::Scheduler::Schedule', {
        ScheduleExpression: 'cron(0 0 * * ? *)',
        ScheduleExpressionTimezone: 'Asia/Seoul',
        FlexibleTimeWindow: { Mode: 'OFF' },
        Target: {
            Arn: { 'Fn::GetAtt': [queue, 'Arn'] },
            Input: JSON.stringify({
                jobType: 'DAILY_BATCH',
                scheduledAt: '<aws.scheduler.scheduled-time>',
            }),
        },
    })
})
