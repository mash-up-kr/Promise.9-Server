import { applyDecorators } from '@nestjs/common'
import {
    ApiBody,
    ApiNoContentResponse,
    ApiOperation,
    ApiParam,
    ApiQuery,
} from '@nestjs/swagger'

import { COMMON_ERROR } from '../../common/exception/common-error-code.constant'
import { MAX_PAGINATION_LIMIT } from '../../common/pagination/pagination.constants'
import {
    ApiCommonErrorResponses,
    ApiCommonResponse,
} from '../../common/swagger/api-response.decorator'
import { AUTH_ERROR } from '../auth/auth-error.constant'

import {
    EnableFolderShareResponseDto,
    SharedFolderResponseDto,
} from './dto/folder.response.dto'
import {
    SaveSharedFolderDto,
    SaveSharedFolderResponseDto,
    SharedFolderSaveStatusResponseDto,
} from './dto/shared-folder-save.dto'
import { FOLDER_ERROR } from './folder-error.constant'

const folderIdParam = (description: string) =>
    ApiParam({
        name: 'folderId',
        required: true,
        type: Number,
        example: 3,
        description,
    })

export const ApiEnableFolderShare = () =>
    applyDecorators(
        ApiOperation({
            summary: '폴더 공유 켜기',
            description:
                '공유 토큰을 만들어 돌려줍니다. 이미 공유 중이면 원래 토큰을 그대로 돌려주므로 공유 링크가 바뀌지 않습니다. 본인 폴더만 가능합니다.',
        }),
        folderIdParam('[필수] 공유할 폴더 ID'),
        ApiCommonResponse(EnableFolderShareResponseDto, {
            description: '`shareToken`(공유 주소에 쓰는 값)과 `sharedAt`',
        }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            AUTH_ERROR.INVALID_TOKEN,
            FOLDER_ERROR.NOT_FOUND,
        ),
    )

export const ApiDisableFolderShare = () =>
    applyDecorators(
        ApiOperation({
            summary: '폴더 공유 끄기',
            description:
                '토큰을 지워서 예전 공유 링크를 바로 막습니다. 다시 켜면 새 토큰이 만들어집니다.',
        }),
        folderIdParam('[필수] 공유를 끌 폴더 ID'),
        ApiNoContentResponse({ description: '성공 (응답 본문 없음)' }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            AUTH_ERROR.INVALID_TOKEN,
            FOLDER_ERROR.NOT_FOUND,
        ),
    )

export const ApiGetSharedFolder = () =>
    applyDecorators(
        ApiOperation({
            summary: '공유 폴더 읽기 (로그인 필요 없음)',
            description:
                '공유 토큰으로 폴더 이름과 그 안의 링크를 저장 최신순으로 돌려줍니다. 읽기만 되고, 메모와 알림 시각 같은 소유자 값은 포함하지 않습니다.',
        }),
        ApiParam({
            name: 'shareToken',
            required: true,
            type: String,
            description: '[필수] 공유 켜기에서 받은 토큰',
        }),
        ApiQuery({
            name: 'cursor',
            required: false,
            type: String,
            description: '[선택] 이전 응답의 `pagination.nextCursor`',
        }),
        ApiQuery({
            name: 'limit',
            required: false,
            type: Number,
            description: `[선택] 한 번에 받을 개수 (최대 ${MAX_PAGINATION_LIMIT})`,
        }),
        ApiCommonResponse(SharedFolderResponseDto, {
            description: '폴더와 링크 목록',
        }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            FOLDER_ERROR.SHARE_NOT_FOUND,
        ),
    )

const shareTokenParam = ApiParam({
    name: 'shareToken',
    required: true,
    type: String,
    description: '[필수] 공유 링크의 토큰',
})

export const ApiGetSharedFolderSaveStatus = () =>
    applyDecorators(
        ApiOperation({
            summary: '공유 폴더 저장 전 상태',
            description:
                '[폴더 저장하기]를 누르기 전에 띄울 안내를 고르는 값을 돌려줍니다. 공유한 본인인지, 이미 저장한 복사본, 이미 저장한 링크 수, 폴더 한도 여부를 알려 줍니다.',
        }),
        shareTokenParam,
        ApiCommonResponse(SharedFolderSaveStatusResponseDto, {
            description: '저장 전 상태',
        }),
        ApiCommonErrorResponses(
            AUTH_ERROR.INVALID_TOKEN,
            FOLDER_ERROR.SHARE_NOT_FOUND,
        ),
    )

export const ApiSaveSharedFolder = () =>
    applyDecorators(
        ApiOperation({
            summary: '공유 폴더를 내 보관함에 저장',
            description: [
                '폴더 이름, 색과 링크의 URL, 제목, 썸네일, AI 요약, AI 태그를 복사합니다. 메모, 리마인드, 즐겨찾기, 직접 단 태그는 복사하지 않습니다. 복사본은 원본과 따로 움직입니다.',
                '아래 순서로 확인하고 처음 맞는 곳에서 끝납니다.',
                '1. 토큰이 없거나 꺼졌으면 `404`(`920004`)',
                '2. 공유한 본인이면 저장하지 않고 원본 `folderId` 와 `isOwner: true`',
                '3. 이미 저장한 폴더면 새로 만들지 않고 기존 복사본 `folderId` 와 `alreadySaved: true`',
                '4. 폴더가 30개면 폴더 없이 링크만 미분류에 저장(`savedToUnclassified: true`, `folderId: null`), 이미 저장한 링크는 건너뜀',
                '5. 아니면 새 폴더를 만들고 링크를 복사. 이미 저장한 링크는 `duplicateLinks` 에 따라 건너뛰거나 새 폴더로 옮김',
                '같은 사용자의 연속 요청은 한 번만 처리되고, 나머지는 3번 응답을 받습니다. 링크가 없는 폴더는 빈 복사본을 만듭니다.',
            ].join('\n\n'),
        }),
        shareTokenParam,
        ApiBody({ type: SaveSharedFolderDto, required: false }),
        ApiCommonResponse(SaveSharedFolderResponseDto, {
            description: '저장 결과',
            dataExample: {
                folderId: 123,
                isOwner: false,
                alreadySaved: false,
                savedToUnclassified: false,
                savedLinkCount: 8,
                skippedLinkCount: 2,
                movedLinkCount: 0,
            },
        }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            AUTH_ERROR.INVALID_TOKEN,
            FOLDER_ERROR.SHARE_NOT_FOUND,
        ),
    )
