import { LinkRepository } from '../link/link.repository'

import { DailyBatchService } from './daily-batch.service'

function setup() {
    const purgeExpired = jest.fn().mockResolvedValue(0)
    const service = new DailyBatchService({
        purgeExpired,
    } as unknown as LinkRepository)
    return { service, purgeExpired }
}

describe('DailyBatchService', () => {
    it('같은 예약 시각으로 500건씩 처리하고 이번 실행의 삭제 건수를 반환한다', async () => {
        const { service, purgeExpired } = setup()
        const scheduledAt = new Date('2024-03-01T00:00:00+09:00')
        purgeExpired.mockResolvedValueOnce(500).mockResolvedValueOnce(3)

        await expect(service.run(scheduledAt)).resolves.toBe(503)
        expect(purgeExpired.mock.calls).toEqual([
            [scheduledAt, 500],
            [scheduledAt, 500],
        ])
    })

    it('묶음 처리 실패를 consumer에 그대로 전달한다', async () => {
        const { service, purgeExpired } = setup()
        const error = new Error('failed')
        purgeExpired.mockResolvedValueOnce(500).mockRejectedValueOnce(error)
        await expect(service.run(new Date(0))).rejects.toBe(error)
        expect(purgeExpired).toHaveBeenCalledTimes(2)
    })

    it.each([new Date(NaN), new Date(Date.now() + 86400000)])(
        '잘못된 예약 시각 %s은 삭제 전에 거부한다',
        async (scheduledAt) => {
            const { service, purgeExpired } = setup()
            await expect(service.run(scheduledAt)).rejects.toThrow('예약 시각')
            expect(purgeExpired).not.toHaveBeenCalled()
        },
    )
})
