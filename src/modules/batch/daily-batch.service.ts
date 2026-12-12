import { Injectable } from '@nestjs/common'

import { LinkRepository } from '../link/link.repository'

const DELETE_BATCH_SIZE = 500

@Injectable()
export class DailyBatchService {
    constructor(private readonly linkRepository: LinkRepository) {}

    async run(scheduledAt: Date): Promise<number> {
        const timestamp = scheduledAt.getTime()
        if (!Number.isFinite(timestamp) || timestamp > Date.now()) {
            throw new Error('일일 배치 예약 시각이 올바르지 않습니다.')
        }

        // 묶음마다 삭제와 이력 저장이 함께 커밋되므로 재시도 시 남은 행만 처리한다.
        let totalDeletedCount = 0
        let deletedCount: number
        do {
            deletedCount = await this.linkRepository.purgeExpired(
                scheduledAt,
                DELETE_BATCH_SIZE,
            )
            totalDeletedCount += deletedCount
        } while (deletedCount === DELETE_BATCH_SIZE)
        return totalDeletedCount
    }
}
