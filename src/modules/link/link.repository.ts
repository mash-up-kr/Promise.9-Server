import { Injectable } from '@nestjs/common'
import {
    and,
    asc,
    Column,
    count,
    desc,
    DrizzleQueryError,
    eq,
    getTableColumns,
    gt,
    inArray,
    isNotNull,
    isNull,
    lt,
    lte,
    max,
    or,
    SQL,
    sql,
} from 'drizzle-orm'

import { BaseException } from '../../common/exception/base.exception'
import { CursorPayload, decodeCursor } from '../../common/pagination/cursor'
import { DatabaseService } from '../../config/database/database.service'
import { FolderRow, folders } from '../folder/folder.schema'
import { FOLDER_ERROR } from '../folder/folder-error.constant'

import { ListLinksQueryInput } from './dto/link.dto'
import { ACTIVE_LINK_URL_INDEX, LinkRow, links } from './link.schema'
import {
    buildLinkScopeConditions,
    linkRetentionInterval,
    recentlyDeletedCondition,
} from './link-conditions'
import { LINK_ERROR } from './link-error.constant'
import { TagRow, tags } from './tag.schema'

// 링크 부분 수정 시 반영할 컬럼 집합 (undefined 필드는 호출부에서 제외한다)
export type LinkUpdatePatch = Partial<typeof links.$inferInsert>

export type LinkAiTagValue = Pick<
    typeof tags.$inferInsert,
    'name' | 'normalizedName' | 'sortOrder'
>

export type LinkListRow = LinkRow & {
    cursorValue: string | null
}

// 공유 폴더에 보여 줄 값만 담은 행. 메모, 알림, AI 요약, 임베딩은 읽지 않는다.
export type SharedLinkRow = Pick<
    LinkRow,
    'id' | 'originalUrl' | 'title' | 'domain' | 'metadata' | 'createdAt'
> & {
    cursorValue: string | null
}

export type LinkEmbeddingSource = Pick<
    LinkRow,
    'id' | 'userId' | 'title' | 'aiSummary'
> & {
    tagNames: string[]
}

// 목록 sortBy 값 → 실제 정렬 컬럼 매핑. nullable 정렬 컬럼은 목록 조건에서 null을 제외한다.
const LINK_SORT_COLUMNS: Record<ListLinksQueryInput['sortBy'], Column> = {
    savedAt: links.createdAt,
    viewedAt: links.viewedAt,
    reminderAt: links.reminderAt,
    deletedAt: links.deletedAt,
}

// 커서 이후 행을 걸러내는 조건을 만든다.
// 정렬은 (sortColumn <dir>, idColumn <dir>)이며 null 위치는 Postgres 기본값
// (DESC → NULLS FIRST, ASC → NULLS LAST)을 그대로 따른다.
function buildCursorCondition(
    sortColumn: Column,
    idColumn: Column,
    order: 'asc' | 'desc',
    cursor: CursorPayload,
    value: SQL | null,
): SQL | undefined {
    if (order === 'desc') {
        // DESC → NULLS FIRST
        if (value === null) {
            // 커서가 null 블록(맨 앞) 안에 있음: 더 뒤의 null 또는 모든 비-null
            return or(
                isNotNull(sortColumn),
                and(isNull(sortColumn), lt(idColumn, cursor.id)),
            )
        }
        return and(
            isNotNull(sortColumn),
            or(
                lt(sortColumn, value),
                and(eq(sortColumn, value), lt(idColumn, cursor.id)),
            ),
        )
    }

    // ASC → NULLS LAST
    if (value === null) {
        return and(isNull(sortColumn), gt(idColumn, cursor.id))
    }
    return or(
        isNull(sortColumn),
        and(
            isNotNull(sortColumn),
            or(
                gt(sortColumn, value),
                and(eq(sortColumn, value), gt(idColumn, cursor.id)),
            ),
        ),
    )
}

// 커서 페이지네이션용 orderBy (정렬 컬럼 + tiebreaker id, 같은 방향).
function buildCursorOrderBy(
    sortColumn: Column,
    idColumn: Column,
    order: 'asc' | 'desc',
): SQL[] {
    const direction = order === 'desc' ? desc : asc
    return [direction(sortColumn), direction(idColumn)]
}

function parseCursorTimestamp(raw: string): SQL {
    const match = raw.match(
        /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3,6})Z$/,
    )

    if (!match || match[1] === '0000') {
        throw new BaseException(LINK_ERROR.INVALID_CURSOR)
    }

    const [, year, month, day, hour, minute, second, fraction] = match
    const millisecondTimestamp = `${year}-${month}-${day}T${hour}:${minute}:${second}.${fraction.slice(0, 3)}Z`
    const date = new Date(millisecondTimestamp)

    if (
        Number.isNaN(date.getTime()) ||
        date.toISOString() !== millisecondTimestamp
    ) {
        throw new BaseException(LINK_ERROR.INVALID_CURSOR)
    }

    return sql`${raw}::timestamptz`
}

@Injectable()
export class LinkRepository {
    constructor(private readonly databaseService: DatabaseService) {}

    private get db() {
        return this.databaseService.db
    }

    async insert(values: typeof links.$inferInsert): Promise<LinkRow> {
        const [row] = await this.throwOnDuplicateUrl(
            () => this.db.insert(links).values(values).returning(),
            values,
        )

        return row
    }

    // 소유권 확인용 단건 조회 (없으면 undefined, 도메인 예외는 서비스가 담당).
    async findOwned(
        userId: number,
        linkId: number,
        options: { includeRecentlyDeleted?: boolean } = {},
    ): Promise<LinkRow | undefined> {
        const active = isNull(links.deletedAt)

        const [row] = await this.db
            .select()
            .from(links)
            .where(
                and(
                    eq(links.id, linkId),
                    eq(links.userId, userId),
                    options.includeRecentlyDeleted
                        ? or(active, recentlyDeletedCondition)
                        : active,
                ),
            )
            .limit(1)

        return row
    }

    update(
        userId: number,
        linkId: number,
        patch: LinkUpdatePatch,
    ): Promise<LinkRow> {
        return this.updateOwned(userId, linkId, patch, isNull(links.deletedAt))
    }

    restore(
        link: Pick<LinkRow, 'id' | 'userId' | 'normalizedUrl'>,
        patch: Pick<LinkUpdatePatch, 'updatedAt' | 'reminderAt'>,
    ): Promise<LinkRow> {
        return this.throwOnDuplicateUrl(
            () =>
                this.updateOwned(
                    link.userId,
                    link.id,
                    { ...patch, deletedAt: null, folderId: null },
                    recentlyDeletedCondition,
                ),
            link,
        )
    }

    private async updateOwned(
        userId: number,
        linkId: number,
        patch: LinkUpdatePatch,
        stateCondition: SQL,
    ): Promise<LinkRow> {
        const [row] = await this.db
            .update(links)
            .set(patch)
            .where(
                and(
                    eq(links.id, linkId),
                    eq(links.userId, userId),
                    stateCondition,
                ),
            )
            .returning()

        if (!row) throw new BaseException(LINK_ERROR.NOT_FOUND)
        return row
    }

    // 실제로 삭제한 행만 이력으로 옮긴다. 이력 기록이 실패하면 삭제도 롤백된다.
    async purgeExpired(scheduledAt: Date, limit: number): Promise<number> {
        const result = await this.db.execute(sql`
            with expired as (
                select l.id from links l
                where l.deleted_at <= ${scheduledAt.toISOString()}::timestamptz - ${linkRetentionInterval}
                order by l.deleted_at, l.id
                limit ${limit} for update of l
            ), removed as (
                delete from links using expired where links.id = expired.id
                returning links.id, links.user_id, links.created_at, links.deleted_at
            )
            insert into link_deletion_logs (link_id, user_id, saved_at, deleted_at)
            select id, user_id, created_at, deleted_at from removed
        `)
        return result.count
    }

    // 목적지와 모든 링크를 같은 transaction에서 검증·잠금해 부분 이동을 막는다.
    // 이미 목적지에 있는 링크는 갱신하지 않아 updatedAt도 유지한다.
    async moveToFolder(
        userId: number,
        linkIds: number[],
        folderId: number | null,
    ): Promise<{
        requestedCount: number
        movedCount: number
        unchangedCount: number
        folderId: number | null
    }> {
        return this.db.transaction(async (tx) => {
            if (folderId !== null) {
                const [folder] = await tx
                    .select({ id: folders.id })
                    .from(folders)
                    .where(
                        and(
                            eq(folders.id, folderId),
                            eq(folders.userId, userId),
                            isNull(folders.deletedAt),
                        ),
                    )
                    .for('update')
                    .limit(1)
                if (!folder) {
                    throw new BaseException(FOLDER_ERROR.NOT_FOUND)
                }
            }

            const rows = await tx
                .select({ id: links.id, folderId: links.folderId })
                .from(links)
                .where(
                    and(
                        eq(links.userId, userId),
                        inArray(links.id, linkIds),
                        isNull(links.deletedAt),
                    ),
                )
                // 겹치는 벌크 요청도 항상 같은 순서로 row lock을 획득해 deadlock을 피한다.
                .orderBy(asc(links.id))
                .for('update')

            if (rows.length !== linkIds.length) {
                throw new BaseException(LINK_ERROR.NOT_FOUND)
            }

            const movedIds = rows
                .filter((row) => row.folderId !== folderId)
                .map((row) => row.id)

            if (movedIds.length > 0) {
                await tx
                    .update(links)
                    .set({ folderId, updatedAt: new Date() })
                    .where(
                        and(
                            eq(links.userId, userId),
                            inArray(links.id, movedIds),
                            isNull(links.deletedAt),
                        ),
                    )
            }

            return {
                requestedCount: linkIds.length,
                movedCount: movedIds.length,
                unchangedCount: linkIds.length - movedIds.length,
                folderId,
            }
        })
    }

    async markViewed(userId: number, linkId: number, viewedAt: Date) {
        return this.db.transaction(async (tx) => {
            const [source] = await tx
                .select({ folderId: links.folderId })
                .from(links)
                .where(
                    and(
                        eq(links.id, linkId),
                        eq(links.userId, userId),
                        isNull(links.deletedAt),
                    ),
                )
                .limit(1)

            if (!source) {
                return undefined
            }

            if (source.folderId !== null) {
                await tx
                    .select({ id: folders.id })
                    .from(folders)
                    .where(
                        and(
                            eq(folders.id, source.folderId),
                            eq(folders.userId, userId),
                            isNull(folders.deletedAt),
                        ),
                    )
                    .for('update')
                    .limit(1)
            }

            const [link] = await tx
                .update(links)
                .set({ viewedAt, updatedAt: viewedAt })
                .where(
                    and(
                        eq(links.id, linkId),
                        eq(links.userId, userId),
                        isNull(links.deletedAt),
                    ),
                )
                .returning({ id: links.id })

            if (!link) {
                return undefined
            }

            if (source.folderId !== null) {
                await tx
                    .update(folders)
                    .set({ viewCount: sql`${folders.viewCount} + 1` })
                    .where(
                        and(
                            eq(folders.id, source.folderId),
                            eq(folders.userId, userId),
                            isNull(folders.deletedAt),
                        ),
                    )
            }

            return link
        })
    }

    // 삭제되지 않은 링크의 분석 결과만 갱신한다.
    async updateActive(
        userId: number,
        linkId: number,
        patch: LinkUpdatePatch,
    ): Promise<void> {
        await this.db
            .update(links)
            .set(patch)
            .where(
                and(
                    eq(links.id, linkId),
                    eq(links.userId, userId),
                    isNull(links.deletedAt),
                ),
            )
    }

    // CONTENT 재수집 기한이 임박한 링크를 조회한다 (content refresh 스케줄러 전용).
    findLinksDueForContentRefresh(
        before: Date,
        limit: number,
    ): Promise<Pick<LinkRow, 'id' | 'userId' | 'originalUrl' | 'finalUrl'>[]> {
        return this.db
            .select({
                id: links.id,
                userId: links.userId,
                originalUrl: links.originalUrl,
                finalUrl: links.finalUrl,
            })
            .from(links)
            .where(
                and(
                    isNotNull(links.contentRefreshDueAt),
                    lte(links.contentRefreshDueAt, before),
                    isNull(links.deletedAt),
                ),
            )
            .orderBy(asc(links.contentRefreshDueAt))
            .limit(limit)
    }

    // 재수집을 예약한 링크의 다음 기한을 미리 미뤄둔다. 수집이 실패해 분석이 기한을 갱신하지
    // 못해도 같은 링크가 매 실행마다 다시 잡히는 것을 막는다.
    async postponeContentRefresh(
        linkIds: number[],
        nextDueAt: Date,
    ): Promise<void> {
        if (linkIds.length === 0) return

        await this.db
            .update(links)
            .set({ contentRefreshDueAt: nextDueAt })
            .where(inArray(links.id, linkIds))
    }

    // 수집한 description을 기존 metadata와 병합하기 위해 현재 metadata만 조회한다.
    async findAnalysisMetadata(
        userId: number,
        linkId: number,
    ): Promise<Pick<LinkRow, 'metadata'> | undefined> {
        const [row] = await this.db
            .select({ metadata: links.metadata })
            .from(links)
            .where(
                and(
                    eq(links.id, linkId),
                    eq(links.userId, userId),
                    isNull(links.deletedAt),
                ),
            )
            .limit(1)

        return row
    }

    // 링크에 연결된 전체 태그를 표시 순서와 생성 순서대로 조회한다.
    findTags(userId: number, linkId: number): Promise<TagRow[]> {
        return this.db
            .select()
            .from(tags)
            .where(and(eq(tags.userId, userId), eq(tags.linkId, linkId)))
            .orderBy(asc(tags.sortOrder), asc(tags.id))
    }

    // 최신 제목·태그·요약으로 링크 임베딩 원본을 만든다.
    async findEmbeddingSource(
        userId: number,
        linkId: number,
    ): Promise<LinkEmbeddingSource | undefined> {
        const link = await this.findOwned(userId, linkId)

        if (!link) return undefined

        const tagRows = await this.findTags(userId, linkId)

        return {
            id: link.id,
            userId: link.userId,
            title: link.customTitle ?? link.title,
            aiSummary: link.aiSummary,
            tagNames: tagRows.map((tag) => tag.name),
        }
    }

    // 생성 중 원본이 바뀌면 낡은 벡터를 버리고 기존 분석 재시도 경로로 넘긴다.
    async updateEmbedding(
        userId: number,
        linkId: number,
        embedding: number[] | null,
        source: LinkEmbeddingSource,
    ): Promise<boolean> {
        const updated = await this.db
            .update(links)
            .set({ embedding })
            .where(
                and(
                    eq(links.id, linkId),
                    eq(links.userId, userId),
                    isNull(links.deletedAt),
                    sql`coalesce(${links.customTitle}, ${links.title}) is not distinct from ${source.title}`,
                    sql`${links.aiSummary} is not distinct from ${source.aiSummary}`,
                    sql`coalesce((
                        select array_agg(${tags.name} order by ${tags.sortOrder}, ${tags.id})
                        from ${tags}
                        where ${tags.userId} = ${userId} and ${tags.linkId} = ${linkId}
                    ), array[]::varchar[]) = array[${sql.join(
                        source.tagNames.map((name) => sql`${name}`),
                        sql`, `,
                    )}]::varchar[]`,
                ),
            )
            .returning({ id: links.id })

        if (updated.length === 0 && (await this.findOwned(userId, linkId))) {
            throw new Error(
                '임베딩 원본이 변경되었습니다. 최신 원본으로 재시도합니다.',
            )
        }

        return updated.length > 0
    }

    // 사용자·규칙 태그는 보존하고 AI 태그만 transaction 안에서 교체한다.
    async replaceAiTags(
        userId: number,
        linkId: number,
        generatedTags: LinkAiTagValue[],
    ): Promise<void> {
        await this.db.transaction(async (tx) => {
            const [link] = await tx
                .select({ id: links.id })
                .from(links)
                .where(
                    and(
                        eq(links.id, linkId),
                        eq(links.userId, userId),
                        isNull(links.deletedAt),
                    ),
                )
                .limit(1)

            if (!link) return

            await tx
                .delete(tags)
                .where(
                    and(
                        eq(tags.linkId, linkId),
                        eq(tags.userId, userId),
                        eq(tags.sourceType, 'ai'),
                    ),
                )

            await tx
                .insert(tags)
                .values(
                    generatedTags.map((tag) => ({
                        userId,
                        linkId,
                        ...tag,
                        sourceType: 'ai',
                    })),
                )
                .onConflictDoNothing()
        })
    }

    // 같은 사용자가 저장한(삭제되지 않은) 동일 정규화 URL이 있는지 조회한다.
    async findActiveByNormalizedUrl(
        userId: number,
        normalizedUrl: string,
    ): Promise<Pick<LinkRow, 'id'> | undefined> {
        const [row] = await this.db
            .select({ id: links.id })
            .from(links)
            .where(
                and(
                    eq(links.userId, userId),
                    eq(links.normalizedUrl, normalizedUrl),
                    isNull(links.deletedAt),
                ),
            )
            .limit(1)

        return row
    }

    // 검색(q)이 없는 목록 조회. 폴더·미분류·삭제·즐겨찾기 필터와 커서 페이지네이션을 적용한다.
    // 검색은 점수 순 정렬이라 search/SearchService의 다중 신호 경로로 처리한다.
    // 다음 페이지 판단을 위해 rows는 limit + 1개, totalCount는 커서와 무관한 전체 수다.
    async list(
        userId: number,
        input: ListLinksQueryInput,
    ): Promise<{ rows: LinkListRow[]; totalCount: number }> {
        const conditions = buildLinkScopeConditions(userId, input)
        if (input.reminder || input.sortBy === 'reminderAt') {
            conditions.push(isNotNull(links.reminderAt))
        }
        if (input.sortBy === 'viewedAt') {
            conditions.push(isNotNull(links.viewedAt))
        }

        // 정렬 기준 시각이 있는 링크만 커서 페이지네이션 대상이다.
        const sortColumn = LINK_SORT_COLUMNS[input.sortBy]

        // 커서 조건은 목록 조회에만 적용하고 totalCount 집계에서는 제외한다.
        const cursorCondition = input.cursor
            ? this.resolveCursorCondition(input.cursor, sortColumn, input.order)
            : undefined

        const [totalCount, rows] = await Promise.all([
            this.countLinks(...conditions),
            this.db
                .select({
                    ...getTableColumns(links),
                    // JS Date는 PostgreSQL microsecond를 millisecond로 잘라 같은 1ms 안의
                    // 행이 다음 페이지에서 누락될 수 있다. DB가 만든 정밀 시각 문자열을
                    // 커서에 그대로 사용해 정렬 조건과 값을 일치시킨다.
                    cursorValue: sql<string | null>`to_char(
                        ${sortColumn} at time zone 'UTC',
                        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                    )`,
                })
                .from(links)
                .where(
                    and(
                        ...conditions,
                        ...(cursorCondition ? [cursorCondition] : []),
                    ),
                )
                .orderBy(
                    ...buildCursorOrderBy(sortColumn, links.id, input.order),
                )
                // 다음 페이지 존재 여부 판단을 위해 limit + 1개를 조회한다.
                .limit(input.limit + 1),
        ])

        return { rows, totalCount }
    }

    // 공유 폴더용 목록 조회. 보여 줄 열만 읽고 전체 개수는 세지 않는다.
    // 저장 최신순이며 다음 페이지 판단을 위해 limit + 1개를 돌려준다.
    async listSharedLinks(
        ownerId: number,
        folderId: number,
        query: { cursor?: string; limit: number },
    ): Promise<SharedLinkRow[]> {
        const cursorCondition = query.cursor
            ? this.resolveCursorCondition(query.cursor, links.createdAt, 'desc')
            : undefined

        return this.db
            .select({
                id: links.id,
                originalUrl: links.originalUrl,
                title: sql<
                    string | null
                >`coalesce(${links.customTitle}, ${links.title})`,
                domain: links.domain,
                metadata: links.metadata,
                createdAt: links.createdAt,
                cursorValue: sql<string | null>`to_char(
                    ${links.createdAt} at time zone 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
                )`,
            })
            .from(links)
            .where(
                and(
                    eq(links.userId, ownerId),
                    eq(links.folderId, folderId),
                    isNull(links.deletedAt),
                    ...(cursorCondition ? [cursorCondition] : []),
                ),
            )
            .orderBy(...buildCursorOrderBy(links.createdAt, links.id, 'desc'))
            .limit(query.limit + 1)
    }

    // 요청 cursor를 목록 쿼리 조건으로 변환한다. 형식이 어긋나면 400.
    private resolveCursorCondition(
        cursor: string,
        sortColumn: Column,
        order: 'asc' | 'desc',
    ): SQL | undefined {
        const decoded = decodeCursor(cursor)
        if (!decoded) {
            throw new BaseException(LINK_ERROR.INVALID_CURSOR)
        }

        const cursorValue =
            decoded.v === null ? null : parseCursorTimestamp(decoded.v)

        return buildCursorCondition(
            sortColumn,
            links.id,
            order,
            decoded,
            cursorValue,
        )
    }

    // 전체/미분류/즐겨찾기/최근삭제 링크 수를 한 번에 계산한다.
    async countSystemFolders(userId: number) {
        const owned = eq(links.userId, userId)

        const [all, uncategorized, favorite, recentlyDeleted] =
            await Promise.all([
                this.countLinks(owned, isNull(links.deletedAt)),
                this.countLinks(
                    owned,
                    isNull(links.folderId),
                    isNull(links.deletedAt),
                ),
                this.countLinks(
                    owned,
                    eq(links.isFavorite, true),
                    isNull(links.deletedAt),
                ),
                this.countLinks(owned, recentlyDeletedCondition),
            ])

        return { all, uncategorized, favorite, recentlyDeleted }
    }

    // 폴더별 활성 링크 수를 그룹 조회한다. (미분류 folderId=null 포함, 맵 변환은 서비스가 담당)
    async countActiveGroupedByFolder(
        userId: number,
    ): Promise<{ folderId: number | null; linkCount: number }[]> {
        return this.db
            .select({ folderId: links.folderId, linkCount: count(links.id) })
            .from(links)
            .where(and(eq(links.userId, userId), isNull(links.deletedAt)))
            .groupBy(links.folderId)
    }

    // 폴더별 마지막 활성 링크 저장 시각을 그룹 조회한다. (미분류 folderId=null 포함, 맵 변환은 서비스가 담당)
    async lastSavedAtGroupedByFolder(userId: number): Promise<
        {
            folderId: number | null
            lastSavedAt: string | Date | null
        }[]
    > {
        return this.db
            .select({
                folderId: links.folderId,
                lastSavedAt: max(links.createdAt),
            })
            .from(links)
            .where(and(eq(links.userId, userId), isNull(links.deletedAt)))
            .groupBy(links.folderId)
    }

    // 링크에 연결된 폴더 참조를 조회한다 (소유권 확인 없이 id·name·color만).
    async findFolder(
        folderId: number,
    ): Promise<Pick<FolderRow, 'id' | 'name' | 'color'> | undefined> {
        const [row] = await this.db
            .select({
                id: folders.id,
                name: folders.name,
                color: folders.color,
            })
            .from(folders)
            .where(eq(folders.id, folderId))
            .limit(1)

        return row
    }

    // 해당 사용자가 소유한 폴더인지 확인용 조회 (없으면 undefined).
    async findFolderOwnedBy(
        userId: number,
        folderId: number,
    ): Promise<Pick<FolderRow, 'id'> | undefined> {
        const [row] = await this.db
            .select({ id: folders.id })
            .from(folders)
            .where(and(eq(folders.id, folderId), eq(folders.userId, userId)))
            .limit(1)

        return row
    }

    // 조건에 맞는 링크 수를 센다.
    private async countLinks(...conditions: SQL[]): Promise<number> {
        const [row] = await this.db
            .select({ value: count() })
            .from(links)
            .where(and(...conditions))

        return row.value
    }

    // 저장과 복구가 경합해도 활성 URL 인덱스 충돌만 중복 링크로 처리한다.
    private async throwOnDuplicateUrl<T>(
        run: () => Promise<T>,
        { userId, normalizedUrl }: Pick<LinkRow, 'userId' | 'normalizedUrl'>,
    ): Promise<T> {
        try {
            return await run()
        } catch (error: unknown) {
            const cause =
                error instanceof DrizzleQueryError ? error.cause : error
            if (
                !(cause instanceof Error) ||
                !('code' in cause) ||
                cause.code !== '23505' ||
                !('constraint_name' in cause) ||
                cause.constraint_name !== ACTIVE_LINK_URL_INDEX
            ) {
                throw error
            }

            const existing = await this.findActiveByNormalizedUrl(
                userId,
                normalizedUrl,
            )
            throw new BaseException({
                ...LINK_ERROR.ALREADY_EXISTS,
                data: existing ? { linkId: existing.id } : undefined,
            })
        }
    }
}
