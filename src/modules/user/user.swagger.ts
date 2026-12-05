import { applyDecorators } from '@nestjs/common'
import { ApiBody, ApiOperation } from '@nestjs/swagger'

import { COMMON_ERROR } from '../../common/exception/common-error-code.constant'
import {
    ApiCommonErrorResponses,
    ApiCommonResponse,
} from '../../common/swagger/api-response.decorator'
import { AUTH_ERROR } from '../auth/auth-error.constant'

import { AppTutorialResponseDto, MeResponseDto } from './dto/user.response.dto'
import {
    MarketingTouchDto,
    UserAttributionResponseDto,
} from './dto/user-attribution.dto'
import { USER_ERROR } from './user-error.constant'

const ME_RESPONSE_EXAMPLE = {
    userId: 1,
    email: 'user@example.com',
    provider: 'google',
    createdAt: '2026-07-13T09:41:00.000Z',
    appTutorialFinishedAt: null,
}

export const ApiGetMe = () =>
    applyDecorators(
        ApiOperation({ summary: '내 정보 조회' }),
        ApiCommonResponse(MeResponseDto, {
            description: '조회 성공',
            dataExample: ME_RESPONSE_EXAMPLE,
        }),
        ApiCommonErrorResponses(AUTH_ERROR.INVALID_TOKEN, USER_ERROR.NOT_FOUND),
    )

export const ApiFinishAppTutorial = () =>
    applyDecorators(
        ApiOperation({
            summary: '앱 튜토리얼 완료 기록',
            description:
                '튜토리얼을 끝냈거나 건너뛰면 부른다. 본문은 없다. 여러 번 불러도 처음 기록한 시각을 그대로 돌려준다.',
        }),
        ApiCommonResponse(AppTutorialResponseDto, {
            description: '기록된 완료 시각',
            dataExample: { appTutorialFinishedAt: '2026-12-03T09:41:00.000Z' },
        }),
        ApiCommonErrorResponses(AUTH_ERROR.INVALID_TOKEN, USER_ERROR.NOT_FOUND),
    )

export const ApiGetAttribution = () =>
    applyDecorators(
        ApiOperation({
            summary: '내 계정의 마케팅 접점 조회',
            description:
                'JWT로 식별한 계정의 최근 접점만 utm으로 반환한다. 저장된 접점이 없으면 null을 반환한다.',
        }),
        ApiCommonResponse(UserAttributionResponseDto, {
            description: '계정의 최근 접점(utm). 접점이 없으면 null',
        }),
        ApiCommonErrorResponses(AUTH_ERROR.INVALID_TOKEN, USER_ERROR.NOT_FOUND),
    )

export const ApiSyncAttribution = () =>
    applyDecorators(
        ApiOperation({
            summary: '내 계정의 마케팅 접점 동기화',
            description:
                '첫 접점은 최초·최근 양쪽에 저장한다. 이후 최초 접점은 보존하고 더 최근 captured_at의 접점만 최근 접점으로 교체한다. 최근 접점만 utm으로 반환한다. UTM이 없는 직접 방문에서는 호출하지 않는다.',
        }),
        ApiBody({ type: MarketingTouchDto }),
        ApiCommonResponse(UserAttributionResponseDto, {
            description: '동기화 후 계정의 최근 접점(utm)',
        }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            AUTH_ERROR.INVALID_TOKEN,
            USER_ERROR.NOT_FOUND,
        ),
    )
