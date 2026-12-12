import { eq, isNull, SQL, sql } from 'drizzle-orm'

import type { ListLinksQueryInput } from './dto/link.dto'
import { links } from './link.schema'

export const linkRetentionInterval = sql`interval '720 hours'`

// NULL인 활성 링크와 정확히 30일이 지난 링크는 모두 제외한다.
export const recentlyDeletedCondition = sql`${links.deletedAt} > statement_timestamp() - ${linkRetentionInterval}`

// 목록과 검색 후보에 동일한 사용자 범위와 필터를 적용한다.
export function buildLinkScopeConditions(
    userId: number,
    input: ListLinksQueryInput,
): SQL[] {
    const conditions = [
        eq(links.userId, userId),
        input.deleted ? recentlyDeletedCondition : isNull(links.deletedAt),
    ]
    if (input.folderId) conditions.push(eq(links.folderId, input.folderId))
    if (input.unassigned) conditions.push(isNull(links.folderId))
    if (input.favorite) conditions.push(eq(links.isFavorite, true))
    return conditions
}
