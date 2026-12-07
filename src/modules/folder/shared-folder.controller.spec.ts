import type { Server } from 'node:http'

import { INestApplication } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtModule, JwtService } from '@nestjs/jwt'
import { PassportModule } from '@nestjs/passport'
import { Test } from '@nestjs/testing'
import request from 'supertest'

import { GlobalExceptionFilter } from '../../common/filters/global-exception.filter'
import { CommonResponseInterceptor } from '../../common/interceptor/response.interceptor'
import { JwtStrategy } from '../auth/strategies/jwt.strategy'

import { FolderService } from './folder.service'
import { SharedFolderController } from './shared-folder.controller'
import { SharedFolderService } from './shared-folder.service'

describe('SharedFolderController 저장', () => {
    let app: INestApplication<Server>
    let token: string
    const sharedFolderService = {
        getSaveStatus: jest.fn(),
        save: jest.fn(),
    }
    const folderService = { getShared: jest.fn() }

    beforeAll(async () => {
        const module = await Test.createTestingModule({
            imports: [
                PassportModule,
                JwtModule.register({ secret: 'test-share-secret' }),
            ],
            controllers: [SharedFolderController],
            providers: [
                JwtStrategy,
                { provide: FolderService, useValue: folderService },
                { provide: SharedFolderService, useValue: sharedFolderService },
                {
                    provide: ConfigService,
                    useValue: {
                        get: () => undefined,
                        getOrThrow: () => 'test-share-secret',
                    },
                },
            ],
        }).compile()
        app = module.createNestApplication()
        app.useGlobalFilters(new GlobalExceptionFilter())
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

    it('공유 폴더 읽기는 로그인 없이 계속 열린다', async () => {
        folderService.getShared.mockResolvedValue({ folderName: '여행' })

        await request(app.getHttpServer())
            .get('/shared-folders/abc')
            .expect(200)
    })

    it('저장 전 상태는 로그인한 사용자 기준으로 돌려준다', async () => {
        sharedFolderService.getSaveStatus.mockResolvedValue({
            isOwner: false,
        })

        await request(app.getHttpServer())
            .get('/shared-folders/abc/save-status')
            .auth(token, { type: 'bearer' })
            .expect(200)

        expect(sharedFolderService.getSaveStatus).toHaveBeenCalledWith(7, 'abc')
    })

    it('저장은 고른 처리 방식을 넘기고, 고르지 않으면 건너뛰기로 본다', async () => {
        sharedFolderService.save.mockResolvedValue({ folderId: 1 })

        await request(app.getHttpServer())
            .post('/shared-folders/abc/save')
            .auth(token, { type: 'bearer' })
            .send({ duplicateLinks: 'move' })
            .expect(200)
        await request(app.getHttpServer())
            .post('/shared-folders/abc/save')
            .auth(token, { type: 'bearer' })
            .send({})
            .expect(200)

        expect(sharedFolderService.save.mock.calls).toEqual([
            [7, 'abc', { duplicateLinks: 'move' }],
            [7, 'abc', { duplicateLinks: 'skip' }],
        ])
    })

    it('모르는 처리 방식은 400 으로 막는다', async () => {
        await request(app.getHttpServer())
            .post('/shared-folders/abc/save')
            .auth(token, { type: 'bearer' })
            .send({ duplicateLinks: 'merge' })
            .expect(400)

        expect(sharedFolderService.save).not.toHaveBeenCalled()
    })

    it.each([
        ['get', '/shared-folders/abc/save-status'],
        ['post', '/shared-folders/abc/save'],
    ] as const)('%s %s 는 로그인이 필요하다', async (method, path) => {
        await request(app.getHttpServer())[method](path).expect(401)

        expect(sharedFolderService.getSaveStatus).not.toHaveBeenCalled()
        expect(sharedFolderService.save).not.toHaveBeenCalled()
    })
})
