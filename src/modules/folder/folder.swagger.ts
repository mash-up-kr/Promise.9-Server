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
    CreateFolderDto,
    ReorderFoldersDto,
    UpdateFolderDto,
} from './dto/folder.dto'
import {
    CreateFolderResponseDto,
    FolderColorsResponseDto,
    GetFolderResponseDto,
    ListFoldersResponseDto,
    UpdateFolderResponseDto,
} from './dto/folder.response.dto'
import { FOLDER_ERROR } from './folder-error.constant'

const LINK_LIST_ITEMS_DESCRIPTION = `
### 폴더처럼 표시되는 링크 목록 항목

\`전체\`, \`미분류\`, \`즐겨찾기\`, \`최근 삭제\`는 화면에서는 폴더처럼 표시되지만 DB의 \`folders\` row가 아닙니다. 따라서 \`folderId\`가 없으며 폴더 생성·수정·삭제 API의 대상이 아닙니다.

- 전체 링크: \`GET /links\`
- 미분류 링크: \`GET /links?unassigned=true\`
- 즐겨찾기 링크: \`GET /links?favorite=true\`
- 최근 삭제된 링크: \`GET /links?deleted=true\` (삭제 후 30일 미만, 기본 삭제 시각 최신순)
`

const LIST_FOLDERS_DESCRIPTION = `
보관함 화면에서 링크 목록 항목별 카운트와 사용자가 생성한 실제 폴더 목록을 함께 반환합니다.

- \`systemFolders\`: 전체·미분류·즐겨찾기·최근 삭제 링크 수입니다. 실제 폴더 row 목록이 아닙니다.
- \`folders\`: 사용자가 생성한 \`folders\` row 목록이며 각 항목에 \`folderId\`와 누적 \`viewCount\`가 있습니다.

### 폴더 순서

- 폴더는 사용자가 편집한 순서(\`PUT /folders/order\`)대로 반환됩니다. 순서를 편집한 적이 없으면 **생성순**입니다.
- 별도의 정렬 기준(\`sortBy\`/\`order\`) 파라미터는 없습니다.
- 홈 화면의 최근 저장 폴더 3개는 \`GET /folders?lastSavedAt=true&limit=3\`으로 요청합니다. \`lastSavedAt=true\`면 마지막 저장 시각(\`lastSavedAt\`) 최신순으로 정렬하며, 저장 이력이 없는 폴더는 항상 뒤로 갑니다.
- 폴더 목록에는 cursor 페이지네이션을 적용하지 않으며 \`pagination\`, \`totalCount\`도 반환하지 않습니다.

${LINK_LIST_ITEMS_DESCRIPTION}
`

const CREATE_FOLDER_DESCRIPTION = `
사용자가 소유할 실제 폴더 row를 생성합니다. 생성된 폴더에는 \`folderId\`가 부여됩니다. 같은 이름의 폴더도 만들 수 있고, 폴더가 이미 30개면 \`409\`(\`920005\`)로 거부합니다.

${LINK_LIST_ITEMS_DESCRIPTION}
`

const UPDATE_FOLDER_DESCRIPTION = `
사용자가 생성한 실제 폴더 row의 정보를 수정합니다. 변경 가능한 속성은 \`folderName\`과 \`color\`이며, 넘어온 값만 반영합니다(최소 하나 필요).

${LINK_LIST_ITEMS_DESCRIPTION}
`

const REMOVE_FOLDER_DESCRIPTION = `
사용자가 생성한 실제 폴더 row를 삭제하고, 해당 폴더의 활성 링크도 최근 삭제로 이동합니다. 링크는 삭제 시각부터 30일 동안 조회·복구할 수 있으며 복구 시 미분류로 이동합니다. 이미 삭제된 링크의 삭제 시각과 복구 기한은 유지합니다. 폴더 처리와 링크 이동은 하나의 transaction으로 실행합니다.

${LINK_LIST_ITEMS_DESCRIPTION}
`

const TIMESTAMP_EXAMPLE = '2026-07-13T09:41:00.000Z'

const LIST_FOLDERS_RESPONSE_EXAMPLE = {
    systemFolders: {
        all: { linkCount: 42 },
        uncategorized: { linkCount: 5 },
        favorite: { linkCount: 7 },
        recentlyDeleted: { linkCount: 3 },
    },
    folders: [
        {
            folderId: 3,
            folderName: '디자인',
            color: '#61a8ef',
            linkCount: 12,
            viewCount: 24,
            lastSavedAt: TIMESTAMP_EXAMPLE,
            isShared: true,
            sharedAt: TIMESTAMP_EXAMPLE,
        },
        {
            folderId: 4,
            folderName: 'AI',
            color: '#b282cc',
            linkCount: 8,
            viewCount: 11,
            lastSavedAt: '2026-07-12T03:20:00.000Z',
            isShared: false,
            sharedAt: null,
        },
    ],
}

const CREATE_FOLDER_RESPONSE_EXAMPLE = {
    folderId: 3,
    folderName: '디자인',
    color: '#000000',
    createdAt: TIMESTAMP_EXAMPLE,
}

const UPDATE_FOLDER_RESPONSE_EXAMPLE = {
    folderId: 3,
    folderName: '프로덕트 디자인',
    color: '#61a8ef',
    updatedAt: TIMESTAMP_EXAMPLE,
}

// 폴더 컨트롤러의 Swagger 계약을 모듈 단위로 관리한다.

export const ApiListFolders = () =>
    applyDecorators(
        ApiOperation({
            summary: '폴더 목록 및 링크 상태별 카운트 조회',
            description: LIST_FOLDERS_DESCRIPTION,
        }),
        ApiQuery({
            name: 'lastSavedAt',
            required: false,
            schema: { type: 'boolean', default: false },
            description:
                '[선택, 기본값: false] true면 마지막 저장 시각(lastSavedAt) 최신순 정렬. 홈 화면 최근 저장 폴더용',
        }),
        ApiQuery({
            name: 'limit',
            required: false,
            schema: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_PAGINATION_LIMIT,
            },
            description: `[선택] 반환할 사용자 폴더 최대 개수. 생략하면 전체 반환, 1~${MAX_PAGINATION_LIMIT}`,
        }),
        ApiCommonResponse(ListFoldersResponseDto, {
            description: '조회 성공',
            dataExample: LIST_FOLDERS_RESPONSE_EXAMPLE,
        }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            AUTH_ERROR.INVALID_TOKEN,
        ),
    )

export const ApiListFolderColors = () =>
    applyDecorators(
        ApiOperation({ summary: '선택 가능한 폴더 색상 목록 조회' }),
        ApiCommonResponse(FolderColorsResponseDto, {
            description: '조회 성공',
        }),
    )

const REORDER_FOLDERS_DESCRIPTION = `
사용자가 편집한 폴더 순서를 저장합니다. 원하는 최종 순서대로 나열한 \`folderIds\` 전체 배열을 보내면, 배열 순서대로 폴더 순서를 확정합니다.

- \`folderIds\`는 사용자의 현재 폴더 **전체**(중복 없이)와 정확히 일치해야 합니다. 누락·미소유·중복 id가 있으면 거부합니다.
- 저장된 순서는 \`GET /folders\`의 \`folders\` 정렬에 반영됩니다.
`

export const ApiReorderFolders = () =>
    applyDecorators(
        ApiOperation({
            summary: '폴더 순서 편집',
            description: REORDER_FOLDERS_DESCRIPTION,
        }),
        ApiBody({
            type: ReorderFoldersDto,
            description:
                '- `folderIds` (필수): 원하는 최종 순서대로 나열한 folderId 전체 배열',
        }),
        ApiNoContentResponse({
            description: '순서 저장 성공 (응답 본문 없음)',
        }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            AUTH_ERROR.INVALID_TOKEN,
            FOLDER_ERROR.REORDER_MISMATCH,
        ),
    )

export const ApiGetFolder = () =>
    applyDecorators(
        ApiOperation({ summary: '폴더 상세 조회 (색상 포함)' }),
        ApiCommonResponse(GetFolderResponseDto, { description: '조회 성공' }),
    )

export const ApiCreateFolder = () =>
    applyDecorators(
        ApiOperation({
            summary: '폴더 생성',
            description: CREATE_FOLDER_DESCRIPTION,
        }),
        ApiBody({
            type: CreateFolderDto,
            description:
                '- `folderName` (필수): 생성할 폴더 이름\n- `color` (선택): 폴더 색상 hex. 미지정 시 기본색(검정) (GET /folders/colors 목록 중 하나)',
        }),
        ApiCommonResponse(CreateFolderResponseDto, {
            status: 201,
            description: '생성 성공',
            dataExample: CREATE_FOLDER_RESPONSE_EXAMPLE,
        }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            AUTH_ERROR.INVALID_TOKEN,
            FOLDER_ERROR.LIMIT_EXCEEDED,
        ),
    )

export const ApiUpdateFolder = () =>
    applyDecorators(
        ApiOperation({
            summary: '폴더 수정 (이름/색상)',
            description: UPDATE_FOLDER_DESCRIPTION,
        }),
        ApiParam({
            name: 'folderId',
            required: true,
            type: Number,
            example: 3,
            description: '[필수] 수정할 사용자 폴더 ID',
        }),
        ApiBody({
            type: UpdateFolderDto,
            description:
                '- `folderName` (선택): 변경할 폴더 이름\n- `color` (선택): 변경할 폴더 색상 hex (GET /folders/colors 목록 중 하나)\n- 최소 하나는 넘겨야 합니다.',
        }),
        ApiCommonResponse(UpdateFolderResponseDto, {
            description: '변경 성공',
            dataExample: UPDATE_FOLDER_RESPONSE_EXAMPLE,
        }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            AUTH_ERROR.INVALID_TOKEN,
            FOLDER_ERROR.NOT_FOUND,
        ),
    )

export const ApiRemoveFolder = () =>
    applyDecorators(
        ApiOperation({
            summary: '폴더 삭제 (하위 링크도 최근 삭제로 이동)',
            description: REMOVE_FOLDER_DESCRIPTION,
        }),
        ApiParam({
            name: 'folderId',
            required: true,
            type: Number,
            example: 3,
            description: '[필수] 삭제할 폴더 ID',
        }),
        ApiNoContentResponse({ description: '삭제 성공 (응답 본문 없음)' }),
        ApiCommonErrorResponses(
            COMMON_ERROR.VALIDATION,
            AUTH_ERROR.INVALID_TOKEN,
            FOLDER_ERROR.NOT_FOUND,
        ),
    )
