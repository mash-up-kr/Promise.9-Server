import type { Server } from 'node:http'

import { INestApplication } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtModule, JwtService } from '@nestjs/jwt'
import { PassportModule } from '@nestjs/passport'
import { Test } from '@nestjs/testing'
import request from 'supertest'

import { CommonResponseInterceptor } from '../../common/interceptor/response.interceptor'
import { JwtStrategy } from '../auth/strategies/jwt.strategy'

import { SocialAccountRepository } from './repository/social-account.repository'
import { UserRepository } from './repository/user.repository'
import { UserController } from './user.controller'
import { UserService } from './user.service'

describe('User API: 앱 튜토리얼 완료 기록', () => {
    let app: INestApplication<Server>
    let token: string
    const repository = {
        findActiveById: jest.fn(),
        markAppTutorialFinished: jest.fn(),
    }

    beforeAll(async () => {
        const module = await Test.createTestingModule({
            imports: [
                PassportModule,
                JwtModule.register({ secret: 'test-tutorial-secret' }),
            ],
            controllers: [UserController],
            providers: [
                UserService,
                JwtStrategy,
                { provide: UserRepository, useValue: repository },
                {
                    provide: SocialAccountRepository,
                    useValue: {
                        findByUserId: () =>
                            Promise.resolve({ provider: 'google' }),
                    },
                },
                {
                    provide: ConfigService,
                    useValue: {
                        get: () => undefined,
                        getOrThrow: () => 'test-tutorial-secret',
                    },
                },
            ],
        }).compile()
        app = module.createNestApplication()
        app.useGlobalInterceptors(new CommonResponseInterceptor())
        await app.listen(0, '127.0.0.1')
        token = module
            .get(JwtService)
            .sign({ sub: 7, type: 'access', purpose: 'primary' })
    })

    beforeEach(() => jest.clearAllMocks())

    afterAll(async () => {
        await app?.close()
    })

    const tutorialFinishedAt = (body: unknown) =>
        (body as { data: { appTutorialFinishedAt: string | null } }).data
            .appTutorialFinishedAt

    const user = (appTutorialFinishedAt: Date | null) => ({
        id: 7,
        email: 'user@example.com',
        createdAt: new Date('2026-10-15T00:00:00.000Z'),
        appTutorialFinishedAt,
    })

    it('내 정보에 튜토리얼을 아직 끝내지 않았으면 null 을 준다', async () => {
        repository.findActiveById.mockResolvedValue(user(null))

        const response = await request(app.getHttpServer())
            .get('/users/me')
            .auth(token, { type: 'bearer' })
            .expect(200)

        expect(tutorialFinishedAt(response.body)).toBeNull()
    })

    it('내 정보에 튜토리얼을 끝낸 시각을 준다', async () => {
        repository.findActiveById.mockResolvedValue(
            user(new Date('2026-12-03T01:00:00.000Z')),
        )

        const response = await request(app.getHttpServer())
            .get('/users/me')
            .auth(token, { type: 'bearer' })
            .expect(200)

        expect(tutorialFinishedAt(response.body)).toBe(
            '2026-12-03T01:00:00.000Z',
        )
    })

    it('완료 기록은 JWT 의 계정에 남기고 저장된 시각을 돌려준다', async () => {
        repository.markAppTutorialFinished.mockResolvedValue(
            new Date('2026-12-01T00:00:00.000Z'),
        )

        const response = await request(app.getHttpServer())
            .put('/users/me/app-tutorial')
            .auth(token, { type: 'bearer' })
            .expect(200)

        expect(response.body).toEqual({
            success: true,
            data: { appTutorialFinishedAt: '2026-12-01T00:00:00.000Z' },
        })
        expect(repository.markAppTutorialFinished).toHaveBeenCalledWith(7)
    })

    it('없거나 탈퇴한 계정은 404 로 막는다', async () => {
        repository.markAppTutorialFinished.mockResolvedValue(undefined)

        await request(app.getHttpServer())
            .put('/users/me/app-tutorial')
            .auth(token, { type: 'bearer' })
            .expect(404)
    })

    it('로그인하지 않으면 기록하지 않는다', async () => {
        await request(app.getHttpServer())
            .put('/users/me/app-tutorial')
            .expect(401)

        expect(repository.markAppTutorialFinished).not.toHaveBeenCalled()
    })
})
