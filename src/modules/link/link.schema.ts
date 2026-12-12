import { AnyColumn, SQL, sql } from 'drizzle-orm'
import {
    bigint,
    boolean,
    index,
    jsonb,
    pgTable,
    text,
    timestamp,
    unique,
    uniqueIndex,
    uuid,
    varchar,
    vector,
} from 'drizzle-orm/pg-core'

import { EMBEDDING_DIMENSIONS } from '../../common/constants/llm'
import { folders } from '../folder/folder.schema'

// links.metadata(jsonb) 구조. 최상위에 version을 두고 버전별 처리기가 파싱한다.
// (docs/database/tables/user_links.md 의 metadata 구조 참조. 테이블명은 links로 구현)
export type LinkMetadata = {
    version: number
    description?: string
    faviconUrl?: string
    images?: Array<{
        url: string
        source?: string
        width?: number
        height?: number
        dominantColor?: string
        // CDN 서명 URL의 TTL 만료 시각 (ISO 8601). TTL이 없으면 없음.
        expiresAt?: string
    }>
}

// 검색 쿼리와 trigram 표현식 인덱스가 반드시 같은 SQL 식을 사용하게 한다.
// 공백·대소문자를 무시하는 현재 검색 UX는 유지하되, 여러 필드는 한 문서로 합친다.
export function normalizedSearchText(
    columns: readonly (AnyColumn | SQL)[],
): SQL<string> {
    const document = sql.join(
        columns.map((column) => sql`coalesce(${column}::text, '')`),
        sql.raw(" || ' ' || "),
    )

    return sql<string>`regexp_replace(lower(${document}), '[[:space:]]', '', 'g')`
}

export const ACTIVE_LINK_URL_INDEX = 'links_user_id_normalized_url_active_idx'

// 사용자가 저장한 링크. URL·수집 메타데이터·AI 요약·상태를 한 테이블에 통합한다(비정규화).
// 같은 URL을 여러 사용자가 저장해도 행은 독립적으로 생성한다.
// 상세 설계는 docs/database/tables/user_links.md 참조.
export const links = pgTable(
    'links',
    {
        id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
        // FK to users는 인증/사용자 시딩 도입 시 추가 (현재는 DEV_USER_ID 사용)
        userId: bigint({ mode: 'number' }).notNull(),
        // 미분류면 null. 폴더 삭제 시 set null.
        folderId: bigint({ mode: 'number' }).references(() => folders.id, {
            onDelete: 'set null',
        }),
        originalUrl: text().notNull(),
        // 사용자별 중복 저장 판단 키 (final_url 우선, 실패 시 original_url 정규화)
        normalizedUrl: text().notNull(),
        finalUrl: text(),
        domain: varchar({ length: 255 }),
        title: varchar({ length: 512 }),
        customTitle: varchar({ length: 512 }),
        // OG/favicon/description/이미지/색상 등 확장 메타데이터
        metadata: jsonb().$type<LinkMetadata>(),
        aiSummary: text(),
        // 링크 비동기 분석 상태: PENDING | SUCCESS | NEEDS_REVIEW | FAILED
        // NEEDS_REVIEW는 요약, 태그는 저장됐지만 AI가 개발자 확인이 필요하다고 판정한 링크다.
        aiSummaryStatus: varchar({ length: 20 }).notNull().default('PENDING'),
        // 의미 검색용 임베딩 벡터. 제목·태그·AI 요약으로 생성하며 미생성 시 null.
        embedding: vector({ dimensions: EMBEDDING_DIMENSIONS }),
        memo: text(),
        reminderAt: timestamp({ withTimezone: true }),
        // 일정 생성·변경 시 새 UUID를 저장하고 이메일·푸시 이력에서 공유한다.
        reminderOccurrenceId: uuid(),
        // 다음 CONTENT 재수집이 필요한 시각. Instagram 등 썸네일 TTL(oe 파라미터) 만료나
        // YouTube API 정책상 30일 주기 갱신처럼, 다시 수집해야 하는 사유 중 가장 이른 시각을 담는다.
        // 둘 다 해당 없으면 null — 스케줄러가 이 컬럼만으로 갱신 대상을 조회한다.
        contentRefreshDueAt: timestamp({ withTimezone: true }),
        isFavorite: boolean().notNull().default(false),
        // 상세 화면을 5초 이상 본 뒤 POST /links/:linkId/view로 갱신한다.
        viewedAt: timestamp({ withTimezone: true }),
        deletedAt: timestamp({ withTimezone: true }),
        createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        // tags의 (link_id, user_id) 복합 FK 타겟 — 태그·링크 소유자 정합성 보장용
        unique('links_id_user_id_unique').on(table.id, table.userId),
        // 활성 링크는 (user_id, normalized_url) 유니크 — 사용자별 중복 저장 방지
        uniqueIndex(ACTIVE_LINK_URL_INDEX)
            .on(table.userId, table.normalizedUrl)
            .where(sql`${table.deletedAt} is null`),
        // 내 링크 목록 최신순
        index('links_user_id_created_at_idx').on(
            table.userId,
            table.createdAt.desc(),
        ),
        // 폴더별 링크 목록
        index('links_user_id_folder_id_created_at_idx')
            .on(table.userId, table.folderId, table.createdAt.desc())
            .where(sql`${table.deletedAt} is null`),
        // 최근 삭제된 항목 조회
        index('links_user_id_deleted_at_idx').on(table.userId, table.deletedAt),
        // 영구 삭제 배치 대상 조회
        index('links_deleted_at_idx')
            .on(table.deletedAt)
            .where(sql`${table.deletedAt} is not null`),
        // CONTENT 재수집 대상 조회 (content refresh 스케줄러)
        index('links_content_refresh_due_at_idx')
            .on(table.contentRefreshDueAt)
            .where(
                sql`${table.deletedAt} is null and ${table.contentRefreshDueAt} is not null`,
            ),
        // 15분 주기 리마인드 배치의 발송 대상 조회
        index('links_reminder_at_active_idx')
            .on(table.reminderAt)
            .where(
                sql`${table.deletedAt} is null and ${table.reminderAt} is not null`,
            ),
        // 현재 검색의 '%부분일치%'를 위한 trigram 표현식 인덱스.
        // 제목과 나머지 콘텐츠는 랭킹 신호가 다르므로 후보 회수도 분리한다.
        index('links_title_search_trgm_idx')
            .using(
                'gin',
                sql`${normalizedSearchText([sql`coalesce(${table.customTitle}, ${table.title})`])} gin_trgm_ops`,
            )
            .where(sql`${table.deletedAt} is null`),
        index('links_content_search_trgm_idx')
            .using(
                'gin',
                sql`${normalizedSearchText([
                    table.aiSummary,
                    table.memo,
                    table.domain,
                    table.originalUrl,
                    table.finalUrl,
                    sql`${table.metadata}->>'description'`,
                ])} gin_trgm_ops`,
            )
            .where(sql`${table.deletedAt} is null`),
        // embedding에는 벡터 인덱스(HNSW)를 걸지 않는다.
        // HNSW는 embedding 단일 컬럼에만 걸려 user_id·폴더 필터보다 먼저 근사 후보를
        // 뽑으므로, 사용자별 데이터가 전체의 일부인 상황에서 후보가 필터에 걸려 사라진다.
        // 현재 규모(사용자당 수백~수천 건)에선 필터 통과분만 정확 스캔하는 편이
        // 빠르고 recall이 100%다. 사용자당 링크가 만 건대로 늘면 인덱스를 재도입한다.
        // (docs/search/link-vector-search.md 참조)
    ],
)

export type LinkRow = typeof links.$inferSelect
