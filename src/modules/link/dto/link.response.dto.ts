import { ApiProperty } from '@nestjs/swagger'

import { CursorPaginationResponseDto } from '../../../common/pagination/pagination.response.dto'

import { LinkTagResponseDto } from './tag.response.dto'

// Swagger 응답 문서용 DTO. 실제 응답은 LinkService가 반환하는 객체를
// CommonResponseInterceptor가 `{ success, data }`로 감싼 형태다.

const TIMESTAMP_EXAMPLE = '2026-07-06T12:34:56.000Z'
const URL_EXAMPLE = 'https://toss.tech/article/slug'
const TITLE_EXAMPLE = '실무에서 바로 쓰는 프론트엔드 성능 최적화'
const THUMBNAIL_EXAMPLE = 'https://static.toss.tech/thumbnail.png'

export class LinkPreviewResponseDto {
    @ApiProperty({
        type: String,
        nullable: true,
        example: TITLE_EXAMPLE,
        description:
            '수집한 제목 (YouTube는 oEmbed, HTML은 og:title → <title>, 없으면 null)',
    })
    title!: string | null

    @ApiProperty({
        type: String,
        nullable: true,
        example: THUMBNAIL_EXAMPLE,
        description:
            '대표 이미지 절대 URL (YouTube는 oEmbed, HTML은 og:image → twitter:image, 없으면 null)',
    })
    thumbnailUrl!: string | null

    @ApiProperty({
        example: 'toss.tech',
        description:
            '표시용 도메인 (YouTube는 youtube.com, HTML은 최종 호스트에서 www. 제거)',
    })
    source!: string
}

export class CreateLinkResponseDto {
    @ApiProperty({
        type: String,
        nullable: true,
        example: TITLE_EXAMPLE,
        description: '표시 제목 (customTitle ?? 수집 제목)',
    })
    title!: string | null

    @ApiProperty({
        type: String,
        nullable: true,
        example: null,
        description: '사용자 지정 제목. null이면 수집 제목 사용',
    })
    customTitle!: string | null

    @ApiProperty({ example: 42, description: '저장된 링크 ID' })
    linkId!: number

    @ApiProperty({ example: URL_EXAMPLE, description: '저장된 URL' })
    url!: string

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: TIMESTAMP_EXAMPLE,
        description: '저장 시각 (ISO 8601)',
    })
    savedAt!: string

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: '2026-08-20T12:00:00.000Z',
        nullable: true,
        description: '리마인드 시각. 설정하지 않았으면 null',
    })
    reminderAt!: string | null
}

export class LinkFolderRefDto {
    @ApiProperty({ example: 3, description: '폴더 ID' })
    folderId!: number

    @ApiProperty({ example: '개발 블로그', description: '폴더 이름' })
    folderName!: string

    @ApiProperty({ example: '#d5d76a', description: '폴더 색상 hex' })
    color!: string
}

export class RelatedLinkDto {
    @ApiProperty({ example: 41, description: '연관 링크 ID' })
    linkId!: number

    @ApiProperty({ example: TITLE_EXAMPLE, description: '연관 링크 제목' })
    title!: string

    @ApiProperty({
        example: THUMBNAIL_EXAMPLE,
        nullable: true,
        description: '연관 링크 썸네일 URL',
    })
    thumbnailUrl!: string | null
}

export class LinkDetailResponseDto {
    @ApiProperty({
        type: String,
        nullable: true,
        example: null,
        description: '사용자 지정 제목. null이면 수집 제목 사용',
    })
    customTitle!: string | null

    @ApiProperty({ example: 42, description: '링크 ID' })
    linkId!: number

    @ApiProperty({ example: URL_EXAMPLE, description: '저장된 URL' })
    url!: string

    @ApiProperty({
        type: LinkFolderRefDto,
        nullable: true,
        description: '소속 폴더 (미분류면 null)',
    })
    folder!: LinkFolderRefDto | null

    @ApiProperty({
        example: THUMBNAIL_EXAMPLE,
        nullable: true,
        description: '썸네일 URL',
    })
    thumbnailUrl!: string | null

    @ApiProperty({
        example: TITLE_EXAMPLE,
        nullable: true,
        description: '표시 제목 (customTitle ?? 수집 제목)',
    })
    title!: string | null

    @ApiProperty({
        type: String,
        example: TITLE_EXAMPLE,
        nullable: true,
        description: '수집 제목. 수집 전이거나 수집하지 못했으면 null',
    })
    collectedTitle!: string | null

    @ApiProperty({ example: 'toss.tech', nullable: true, description: '출처' })
    source!: string | null

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: TIMESTAMP_EXAMPLE,
        nullable: true,
        description: '원문 발행 시각 (ISO 8601)',
    })
    publishedAt!: string | null

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: TIMESTAMP_EXAMPLE,
        description: '저장 시각 (ISO 8601)',
    })
    savedAt!: string

    @ApiProperty({
        example: false,
        description: '즐겨찾기 여부',
    })
    isFavorite!: boolean

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: '2026-07-06T12:34:56.000Z',
        nullable: true,
        description: '마지막 조회 시각. 조회 이력이 없으면 null',
    })
    viewedAt!: string | null

    @ApiProperty({
        enum: ['PENDING', 'SUCCESS', 'FAILED'],
        example: 'PENDING',
        description:
            'AI 요약 처리 상태. 자동 재시도 중에도 PENDING이며 최종 실패가 확정되면 FAILED',
    })
    processingStatus!: 'PENDING' | 'SUCCESS' | 'FAILED'

    @ApiProperty({
        example: null,
        nullable: true,
        description:
            'AI 요약. 전체 분석 상태와 별개로 부분 결과가 존재할 수 있음',
    })
    aiSummary!: string | null

    @ApiProperty({
        type: [LinkTagResponseDto],
        description: '현재 저장된 태그 목록. 태그가 없으면 빈 배열',
    })
    tags!: LinkTagResponseDto[]

    @ApiProperty({
        example: '나중에 꼭 읽기',
        nullable: true,
        description: '메모',
    })
    memo!: string | null

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: '2026-08-20T12:00:00.000Z',
        nullable: true,
        description: '리마인드 시각. 설정하지 않았으면 null',
    })
    reminderAt!: string | null

    @ApiProperty({
        type: [RelatedLinkDto],
        description: '연관 링크. 결과가 없으면 빈 배열',
    })
    relatedLinks!: RelatedLinkDto[]
}

export class UpdateLinkResponseDto {
    @ApiProperty({
        type: String,
        nullable: true,
        example: TITLE_EXAMPLE,
        description: '표시 제목 (customTitle ?? 수집 제목)',
    })
    title!: string | null

    @ApiProperty({
        type: String,
        nullable: true,
        example: null,
        description: '사용자 지정 제목. null이면 수집 제목 사용',
    })
    customTitle!: string | null

    @ApiProperty({ example: 42, description: '링크 ID' })
    linkId!: number

    @ApiProperty({
        example: 3,
        nullable: true,
        description: '변경된 폴더 ID (미분류면 null)',
    })
    folderId!: number | null

    @ApiProperty({
        example: '나중에 꼭 읽기',
        nullable: true,
        description: '메모',
    })
    memo!: string | null

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: '2026-08-20T12:00:00.000Z',
        nullable: true,
        description: '변경 후 리마인드 시각. 해제되었으면 null',
    })
    reminderAt!: string | null

    @ApiProperty({
        example: true,
        description: '변경 후 즐겨찾기 여부',
    })
    isFavorite!: boolean

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: TIMESTAMP_EXAMPLE,
        description: '수정 시각 (ISO 8601)',
    })
    updatedAt!: string
}

export class MoveLinksToFolderResponseDto {
    @ApiProperty({
        example: 3,
        description: '중복 제거 후 요청된 링크 수',
    })
    requestedCount!: number

    @ApiProperty({
        example: 2,
        description: '목적지 폴더가 달라 실제로 이동한 링크 수',
    })
    movedCount!: number

    @ApiProperty({
        example: 1,
        description: '이미 목적지에 있어 변경하지 않은 링크 수',
    })
    unchangedCount!: number

    @ApiProperty({
        example: 7,
        nullable: true,
        description: '이동한 목적지 폴더 ID (미분류면 null)',
    })
    folderId!: number | null
}

export class RestoreLinkResponseDto {
    @ApiProperty({ example: 42, description: '링크 ID' })
    linkId!: number

    @ApiProperty({
        example: null,
        nullable: true,
        description: '복구 후 폴더 (항상 미분류이므로 null)',
    })
    folderId!: number | null

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: TIMESTAMP_EXAMPLE,
        description: '복구 시각 (ISO 8601)',
    })
    restoredAt!: string
}

export class LinkListItemDto {
    @ApiProperty({ example: 42, description: '링크 ID' })
    linkId!: number

    @ApiProperty({
        example: TITLE_EXAMPLE,
        nullable: true,
        description: '표시 제목 (customTitle ?? 수집 제목)',
    })
    title!: string | null

    @ApiProperty({ example: 'toss.tech', nullable: true, description: '출처' })
    source!: string | null

    @ApiProperty({
        type: LinkTagResponseDto,
        nullable: true,
        description:
            '목록 카드에 표시할 대표 태그. 대표 태그 선정 로직 구현 전에는 null',
    })
    representativeTag!: LinkTagResponseDto | null

    @ApiProperty({
        example: THUMBNAIL_EXAMPLE,
        nullable: true,
        description: '썸네일 URL',
    })
    thumbnailUrl!: string | null

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: TIMESTAMP_EXAMPLE,
        description: '저장 시각 (ISO 8601)',
    })
    savedAt!: string

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: '2026-08-20T12:00:00.000Z',
        nullable: true,
        description: '리마인드 시각. 설정하지 않았으면 null',
    })
    reminderAt!: string | null

    @ApiProperty({
        enum: ['PENDING', 'SUCCESS', 'FAILED'],
        example: 'SUCCESS',
        description:
            'AI 요약 처리 상태. 상세 응답과 같은 값이며 자동 재시도 대기·실행 중에도 PENDING',
    })
    processingStatus!: 'PENDING' | 'SUCCESS' | 'FAILED'

    @ApiProperty({
        example: 0.87342,
        nullable: true,
        description: '검색 결과 점수. 검색하지 않은 일반 목록에서는 null',
    })
    score!: number | null
}

export class ListLinksResponseDto {
    @ApiProperty({ type: [LinkListItemDto], description: '링크 목록' })
    links!: LinkListItemDto[]

    @ApiProperty({
        type: CursorPaginationResponseDto,
        description: 'cursor 페이지네이션 정보',
    })
    pagination!: CursorPaginationResponseDto

    @ApiProperty({
        example: 1,
        description: '필터 조건에 해당하는 전체 링크 수',
    })
    totalCount!: number
}
