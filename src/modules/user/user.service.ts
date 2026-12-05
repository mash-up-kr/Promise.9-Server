import { Injectable } from '@nestjs/common'

import { BaseException } from '../../common/exception/base.exception'

import { SocialAccountRepository } from './repository/social-account.repository'
import { UserRepository } from './repository/user.repository'
import { MarketingTouch } from './user-attribution'
import { USER_ERROR } from './user-error.constant'

export interface UserAttributionResponse {
    userId: number
    utm: MarketingTouch | null
}

export interface MeResponse {
    userId: number
    email: string
    provider: string
    createdAt: Date
    appTutorialFinishedAt: Date | null
}

export interface AppTutorialResponse {
    appTutorialFinishedAt: Date
}

@Injectable()
export class UserService {
    constructor(
        private readonly userRepository: UserRepository,
        private readonly socialAccountRepository: SocialAccountRepository,
    ) {}

    async getMe(userId: number): Promise<MeResponse> {
        const user = await this.userRepository.findActiveById(userId)

        if (!user) {
            throw new BaseException(USER_ERROR.NOT_FOUND)
        }

        const socialAccount =
            await this.socialAccountRepository.findByUserId(userId)

        return {
            userId: user.id,
            email: user.email,
            provider: socialAccount?.provider ?? 'unknown',
            createdAt: user.createdAt,
            appTutorialFinishedAt: user.appTutorialFinishedAt ?? null,
        }
    }

    // 튜토리얼을 끝냈거나 건너뛴 것을 서버에 남겨 기기를 바꿔도 다시 띄우지 않게 한다.
    async finishAppTutorial(userId: number): Promise<AppTutorialResponse> {
        const finishedAt =
            await this.userRepository.markAppTutorialFinished(userId)

        if (!finishedAt) {
            throw new BaseException(USER_ERROR.NOT_FOUND)
        }

        return { appTutorialFinishedAt: finishedAt }
    }

    async getAttribution(userId: number): Promise<UserAttributionResponse> {
        const user = await this.userRepository.findActiveById(userId)
        if (!user) throw new BaseException(USER_ERROR.NOT_FOUND)

        return { userId: user.id, utm: user.lastMarketingTouch }
    }

    async syncAttribution(
        userId: number,
        touch: MarketingTouch,
    ): Promise<UserAttributionResponse> {
        const attribution = await this.userRepository.syncAttribution(
            userId,
            touch,
        )
        if (!attribution) throw new BaseException(USER_ERROR.NOT_FOUND)
        return {
            userId: attribution.userId,
            utm: attribution.lastMarketingTouch,
        }
    }
}
