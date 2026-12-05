import { Injectable } from '@nestjs/common'
import { and, eq, isNull, sql } from 'drizzle-orm'

import { BaseException } from '../../../common/exception/base.exception'
import {
    DatabaseService,
    DbExecutor,
} from '../../../config/database/database.service'
import { pushTokens } from '../../notification/notification.schema'
import { users } from '../schema/user.schema'
import { MarketingTouch, mergeMarketingTouches } from '../user-attribution'
import { USER_ERROR } from '../user-error.constant'

import { SocialAccountRepository } from './social-account.repository'

// 회원(users) 테이블 접근과, users·social을 아우르는 user 도메인 트랜잭션을 담당한다.
@Injectable()
export class UserRepository {
    constructor(
        private readonly databaseService: DatabaseService,
        private readonly socialAccountRepository: SocialAccountRepository,
    ) {}

    private get db() {
        return this.databaseService.db
    }

    findActiveById(userId: number) {
        return this.db.query.users.findFirst({
            where: and(eq(users.id, userId), isNull(users.deletedAt)),
        })
    }

    // 앱 튜토리얼 완료 시각을 남긴다. 이미 있으면 처음 값을 그대로 두고, 탈퇴했거나 없는 회원이면 undefined.
    async markAppTutorialFinished(userId: number): Promise<Date | undefined> {
        const [row] = await this.db
            .update(users)
            .set({
                appTutorialFinishedAt: sql`coalesce(${users.appTutorialFinishedAt}, now())`,
            })
            .where(and(eq(users.id, userId), isNull(users.deletedAt)))
            .returning({ appTutorialFinishedAt: users.appTutorialFinishedAt })

        return row?.appTutorialFinishedAt ?? undefined
    }

    async syncAttribution(userId: number, touch: MarketingTouch) {
        return this.db.transaction(async (tx) => {
            // 같은 계정의 다른 기기가 동시에 동기화해도 최초 접점과 최신 시각을 보존한다.
            const [stored] = await tx
                .select({
                    userId: users.id,
                    firstMarketingTouch: users.firstMarketingTouch,
                    lastMarketingTouch: users.lastMarketingTouch,
                })
                .from(users)
                .where(and(eq(users.id, userId), isNull(users.deletedAt)))
                .for('update')

            if (!stored) return undefined

            const attribution = mergeMarketingTouches(stored, touch)
            if (attribution !== stored) {
                await tx
                    .update(users)
                    .set({ ...attribution, updatedAt: new Date() })
                    .where(eq(users.id, userId))
            }
            return { userId, ...attribution }
        })
    }

    // 소셜 로그인 시 회원을 upsert하고 소셜 계정을 연결한다.
    // 이미 이 provider로 연동된 적이 있으면 그 회원으로 바로 로그인시킨다.
    // 처음 연동하는 provider인데 이메일이 기존 회원과 겹치면, provider 간 계정을
    // 자동으로 병합하지 않고 거부한다 — 이메일 소유를 검증해주지 않는 provider(Kakao
    // 등)가 있어, 병합을 허용하면 남의 이메일을 자칭해 계정을 탈취할 수 있기 때문이다.
    async upsertWithSocialAccount(input: {
        email: string
        provider: string
        providerUserId: string
    }): Promise<{ userId: number; isNewUser: boolean }> {
        return this.db.transaction(async (tx) => {
            const existingSocialAccount =
                await this.socialAccountRepository.findByProviderUser(
                    input.provider,
                    input.providerUserId,
                    tx,
                )

            if (existingSocialAccount) {
                return {
                    userId: existingSocialAccount.userId,
                    isNewUser: false,
                }
            }

            const existingUser = await tx.query.users.findFirst({
                where: and(
                    eq(users.email, input.email),
                    isNull(users.deletedAt),
                ),
            })

            if (existingUser) {
                const conflictingSocialAccount =
                    await this.socialAccountRepository.findByUserId(
                        existingUser.id,
                        tx,
                    )

                throw new BaseException({
                    ...USER_ERROR.EMAIL_ALREADY_REGISTERED,
                    message: conflictingSocialAccount
                        ? `이미 ${conflictingSocialAccount.provider} 계정으로 가입된 이메일입니다. ${conflictingSocialAccount.provider}로 로그인해주세요.`
                        : USER_ERROR.EMAIL_ALREADY_REGISTERED.message,
                })
            }

            const [user] = await tx
                .insert(users)
                .values({ email: input.email })
                .returning({ id: users.id })

            await this.socialAccountRepository.insertIgnoreConflict(
                {
                    userId: user.id,
                    provider: input.provider,
                    providerUserId: input.providerUserId,
                    providerEmail: input.email,
                },
                tx,
            )

            return { userId: user.id, isNewUser: true }
        })
    }

    // 회원 탈퇴 시 user 도메인 정리: 소셜 연동을 지우고 유저는 hard delete 대신 soft delete한다.
    // (리프레시 토큰 삭제는 auth 도메인 소관이라 호출부인 AuthService가 같은 트랜잭션에서 함께 처리한다.)
    async deleteAccount(userId: number, executor: DbExecutor = this.db) {
        await this.socialAccountRepository.deleteByUserId(userId, executor)

        await executor
            .update(users)
            .set({ deletedAt: new Date() })
            .where(and(eq(users.id, userId), isNull(users.deletedAt)))

        // 계정 행 잠금 이후 토큰을 정리해 동시 등록이 탈퇴 이후 남지 않도록 한다.
        await executor.delete(pushTokens).where(eq(pushTokens.userId, userId))
    }
}
