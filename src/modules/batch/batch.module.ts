import { Module } from '@nestjs/common'

import { LinkModule } from '../link/link.module'

import { DailyBatchConsumer } from './daily-batch.consumer'
import { DailyBatchService } from './daily-batch.service'

@Module({
    imports: [LinkModule],
    providers: [DailyBatchConsumer, DailyBatchService],
})
export class BatchModule {}
