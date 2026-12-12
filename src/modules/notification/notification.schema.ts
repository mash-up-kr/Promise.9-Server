import { sql } from 'drizzle-orm'
import {
    bigint,
    boolean,
    check,
    foreignKey,
    index,
    pgTable,
    text,
    timestamp,
    unique,
    uuid,
    varchar,
} from 'drizzle-orm/pg-core'

import { links } from '../link/link.schema'
import { users } from '../user/schema/user.schema'

export const pushTokens = pgTable(
    'push_tokens',
    {
        id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
        userId: bigint({ mode: 'number' })
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        token: text().notNull().unique(),
        platform: varchar({ length: 10, enum: ['ios', 'android'] }).notNull(),
        createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        check(
            'push_tokens_platform_check',
            sql`${table.platform} in ('ios', 'android')`,
        ),
        check('push_tokens_token_check', sql`length(trim(${table.token})) > 0`),
        index('push_tokens_user_id_idx').on(table.userId),
    ],
)

export const notificationSettings = pgTable(
    'notification_settings',
    {
        id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
        userId: bigint({ mode: 'number' })
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        channel: varchar({ length: 10, enum: ['email', 'push'] }).notNull(),
        enabled: boolean().notNull(),
        createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        unique('notification_settings_user_channel_unique').on(
            table.userId,
            table.channel,
        ),
        check(
            'notification_settings_channel_check',
            sql`${table.channel} in ('email', 'push')`,
        ),
    ],
)

// PostgreSQL은 복합 FK에서 NULL로 바꿀 컬럼을 지정할 수 있다. Drizzle의 액션 타입은
// 컬럼 목록을 표현하지 못하므로 SQL과 스냅샷에는 실제 PostgreSQL 구문을 전달한다.
const historyLinkOnDelete = 'set null (link_id)' as 'set null'

export const emailHistories = pgTable(
    'email_histories',
    {
        id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
        userId: bigint({ mode: 'number' }).notNull(),
        linkId: bigint({ mode: 'number' }),
        // 회차 UUID는 스케줄러가 한 번 생성하고 모든 채널·재시도에서 재사용한다.
        occurrenceId: uuid().notNull(),
        status: varchar({
            length: 20,
            enum: ['PENDING', 'ACCEPTED', 'FAILED', 'UNKNOWN'],
        })
            .notNull()
            .default('PENDING'),
        sesMessageId: varchar({ length: 255 }),
        createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        foreignKey({
            name: 'email_histories_link_owner_fk',
            columns: [table.linkId, table.userId],
            foreignColumns: [links.id, links.userId],
        }).onDelete(historyLinkOnDelete),
        unique('email_histories_link_occurrence_unique').on(
            table.linkId,
            table.occurrenceId,
        ),
        check(
            'email_histories_status_check',
            sql`${table.status} in ('PENDING', 'ACCEPTED', 'FAILED', 'UNKNOWN')`,
        ),
        check(
            'email_histories_accepted_message_check',
            sql`${table.status} <> 'ACCEPTED' or ${table.sesMessageId} is not null`,
        ),
        index('email_histories_status_updated_at_idx').on(
            table.status,
            table.updatedAt,
        ),
    ],
)

export const pushHistories = pgTable(
    'push_histories',
    {
        id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
        userId: bigint({ mode: 'number' }).notNull(),
        linkId: bigint({ mode: 'number' }),
        occurrenceId: uuid().notNull(),
        // 기기별 중복 발송 방지와 receipt의 DeviceNotRegistered 정리에 쓴다. 토큰이 지워지면 NULL.
        pushTokenId: bigint({ mode: 'number' }).references(
            () => pushTokens.id,
            { onDelete: 'set null' },
        ),
        status: varchar({
            length: 20,
            enum: ['PENDING', 'ACCEPTED', 'RECEIPT_OK', 'FAILED', 'UNKNOWN'],
        })
            .notNull()
            .default('PENDING'),
        ticketId: varchar({ length: 255 }),
        errorCode: varchar({ length: 100 }),
        createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        foreignKey({
            name: 'push_histories_link_owner_fk',
            columns: [table.linkId, table.userId],
            foreignColumns: [links.id, links.userId],
        }).onDelete(historyLinkOnDelete),
        unique('push_histories_link_occurrence_token_unique').on(
            table.linkId,
            table.occurrenceId,
            table.pushTokenId,
        ),
        check(
            'push_histories_status_check',
            sql`${table.status} in ('PENDING', 'ACCEPTED', 'RECEIPT_OK', 'FAILED', 'UNKNOWN')`,
        ),
        check(
            'push_histories_accepted_ticket_check',
            sql`${table.status} not in ('ACCEPTED', 'RECEIPT_OK') or ${table.ticketId} is not null`,
        ),
        index('push_histories_link_id_idx').on(table.linkId),
        index('push_histories_push_token_id_idx').on(table.pushTokenId),
        index('push_histories_status_updated_at_idx').on(
            table.status,
            table.updatedAt,
        ),
    ],
)

export type PushTokenRow = typeof pushTokens.$inferSelect
export type NotificationSettingRow = typeof notificationSettings.$inferSelect
export type EmailHistoryRow = typeof emailHistories.$inferSelect
export type PushHistoryRow = typeof pushHistories.$inferSelect
