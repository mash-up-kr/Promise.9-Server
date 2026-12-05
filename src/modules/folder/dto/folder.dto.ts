import { ApiProperty } from '@nestjs/swagger'
import { z } from 'zod'

import {
    DEFAULT_PAGINATION_LIMIT,
    MAX_PAGINATION_LIMIT,
} from '../../../common/pagination/pagination.constants'
import {
    DEFAULT_FOLDER_COLOR,
    FOLDER_COLOR_SET,
    FOLDER_COLORS,
    FOLDER_NAME_MAX_LENGTH,
    RESERVED_FOLDER_NAMES,
} from '../folder.constants'

// 폴더 이름 공통 검증: 트림 후 길이 제한 + 예약어 금지
const folderNameSchema = z
    .string()
    .trim()
    .min(1)
    .max(FOLDER_NAME_MAX_LENGTH)
    .refine((name) => !RESERVED_FOLDER_NAMES.includes(name), {
        message: '사용할 수 없는 폴더 이름입니다.',
    })

// 폴더 색상 공통 검증: 소문자로 정규화한 뒤 백엔드 팔레트에 있는 hex인지 확인
const folderColorSchema = z
    .string()
    .trim()
    .transform((color) => color.toLowerCase())
    .refine((color) => FOLDER_COLOR_SET.has(color), {
        message: '사용할 수 없는 폴더 색상입니다.',
    })

export const createFolderSchema = z.object({
    folderName: folderNameSchema,
    // 미지정 시 기본색(검정)으로 저장
    color: folderColorSchema.default(DEFAULT_FOLDER_COLOR),
})
export type CreateFolderInput = z.infer<typeof createFolderSchema>

// 이름·색상 중 넘어온 값만 부분 수정. 최소 하나는 있어야 한다.
export const updateFolderSchema = z
    .object({
        folderName: folderNameSchema.optional(),
        color: folderColorSchema.optional(),
    })
    .refine(
        (input) => input.folderName !== undefined || input.color !== undefined,
        { message: '변경할 이름 또는 색상을 입력해주세요.' },
    )
export type UpdateFolderInput = z.infer<typeof updateFolderSchema>

// 쿼리스트링은 문자열이라 'true'/'false'를 boolean으로 변환한다.
const booleanQuerySchema = z.preprocess((value) => {
    if (value === 'true') return true
    if (value === 'false') return false
    return value
}, z.boolean())

// strict: 제거된 이전 정렬 파라미터(sortBy/order 등)를 조용히 무시하지 않고 400으로
// 막는다. (구 계약을 쓰는 클라이언트가 편집순 상위 3개를 최근 저장 폴더로 오인하는 걸 방지)
export const listFoldersQuerySchema = z
    .object({
        // 홈 화면 '최근 저장 폴더'용. true면 마지막 저장 시각(lastSavedAt) 최신순으로 정렬한다.
        // (미지정 시 false — 사용자가 편집한 순서, 편집 전이면 생성순)
        lastSavedAt: booleanQuerySchema.optional().default(false),
        limit: z.coerce
            .number()
            .int()
            .min(1)
            .max(MAX_PAGINATION_LIMIT)
            .optional(),
    })
    .strict()
export type ListFoldersQueryInput = z.infer<typeof listFoldersQuerySchema>

// 공유 폴더 읽기. 로그인 없이 열리는 경로라 받는 값을 cursor 와 limit 로만 좁힌다.
export const sharedFolderQuerySchema = z
    .object({
        cursor: z.string().trim().min(1).optional(),
        limit: z.coerce
            .number()
            .int()
            .min(1)
            .max(MAX_PAGINATION_LIMIT)
            .optional()
            .default(DEFAULT_PAGINATION_LIMIT),
    })
    .strict()
export type SharedFolderQueryInput = z.infer<typeof sharedFolderQuerySchema>

// 공유 폴더 저장: 이미 저장한 링크를 원래 자리에 둘지(skip), 새 폴더로 옮길지(move)
export const DUPLICATE_LINK_MODES = ['skip', 'move'] as const
export type DuplicateLinkMode = (typeof DUPLICATE_LINK_MODES)[number]
export const saveSharedFolderSchema = z
    .object({
        duplicateLinks: z.enum(DUPLICATE_LINK_MODES).optional().default('skip'),
    })
    .strict()
export type SaveSharedFolderInput = z.infer<typeof saveSharedFolderSchema>

// 폴더 순서 편집: 원하는 최종 순서대로 나열한 folderId 전체 배열을 받는다.
// (사용자 폴더 수가 적어 전체를 통째로 다시 쓰는 방식으로 순서를 확정한다)
export const reorderFoldersSchema = z.object({
    folderIds: z
        .array(z.number().int().positive())
        .min(1)
        .refine((ids) => new Set(ids).size === ids.length, {
            message: '중복된 folderId가 있습니다.',
        }),
})
export type ReorderFoldersInput = z.infer<typeof reorderFoldersSchema>

// Swagger 문서용 (런타임 검증은 위의 zod 스키마가 담당)
export class CreateFolderDto {
    @ApiProperty({ example: '개발 블로그', description: '[필수] 폴더 이름' })
    folderName!: string

    @ApiProperty({
        required: false,
        enum: FOLDER_COLORS,
        default: DEFAULT_FOLDER_COLOR,
        description:
            '폴더 색상 hex (미지정 시 기본색). GET /folders/colors 목록 중 하나',
    })
    color?: string
}

export class UpdateFolderDto {
    @ApiProperty({
        required: false,
        example: '읽을거리',
        description: '변경할 폴더 이름',
    })
    folderName?: string

    @ApiProperty({
        required: false,
        enum: FOLDER_COLORS,
        description: '변경할 폴더 색상 hex. GET /folders/colors 목록 중 하나',
    })
    color?: string
}

export class ReorderFoldersDto {
    @ApiProperty({
        type: [Number],
        example: [4, 2, 3, 1],
        description:
            '[필수] 원하는 최종 순서대로 나열한 folderId 전체 배열. 사용자의 현재 폴더 전체(중복 없이)와 정확히 일치해야 한다.',
    })
    folderIds!: number[]
}
