import { bigint, pgTable, timestamp } from 'drizzle-orm/pg-core'

// 원본 URL이나 본문 없이 영구 삭제된 링크의 저장·삭제 이력만 남긴다.
export const linkDeletionLogs = pgTable('link_deletion_logs', {
    linkId: bigint({ mode: 'number' }).primaryKey(),
    userId: bigint({ mode: 'number' }).notNull(),
    savedAt: timestamp({ withTimezone: true }).notNull(),
    deletedAt: timestamp({ withTimezone: true }).notNull(),
})
