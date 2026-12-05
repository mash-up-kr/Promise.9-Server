import { isNotNull } from 'drizzle-orm'
import {
    bigint,
    index,
    integer,
    pgTable,
    timestamp,
    uniqueIndex,
    varchar,
} from 'drizzle-orm/pg-core'

import {
    DEFAULT_FOLDER_COLOR,
    FOLDER_COLOR_LENGTH,
    FOLDER_NAME_MAX_LENGTH,
    SHARE_TOKEN_LENGTH,
} from './folder.constants'

// 사용자가 생성하는 실제 폴더. 화면의 전체/미분류/즐겨찾기/최근삭제는 row가 아니라 링크 조회 조건으로 처리한다.
// 정책상 같은 이름의 폴더를 여러 개 둘 수 있다(공유 폴더 복사본도 원래 이름을 그대로 쓴다).
export const folders = pgTable(
    'folders',
    {
        id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
        userId: bigint({ mode: 'number' }).notNull(),
        name: varchar({ length: FOLDER_NAME_MAX_LENGTH }).notNull(),
        // 폴더 색상 hex (#RRGGBB). 백엔드 팔레트 안의 값만 저장되며 기본은 검정.
        color: varchar({ length: FOLDER_COLOR_LENGTH })
            .notNull()
            .default(DEFAULT_FOLDER_COLOR),
        sortOrder: integer(),
        // 공유 링크용 추측 불가 토큰. 비어 있으면 공유 중이 아니다.
        shareToken: varchar({ length: SHARE_TOKEN_LENGTH }),
        // 공유를 처음 켠 시각. 공유를 끄면 비운다.
        sharedAt: timestamp({ withTimezone: true }),
        // 공유 폴더를 저장해 만든 복사본이면 원본 폴더 ID. 같은 폴더를 두 번 저장하지 않게 한다.
        // 원본이 지워져도 복사본은 남아야 하므로 FK 는 걸지 않는다.
        sourceFolderId: bigint({ mode: 'number' }),
        viewCount: integer().notNull().default(0),
        createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
        deletedAt: timestamp({ withTimezone: true }),
    },
    (table) => [
        // 사용자별 폴더 목록과 개수 확인용
        index('folders_user_id_idx').on(table.userId),
        // 공유 토큰은 전체에서 유일해야 링크 하나가 폴더 하나만 가리킨다.
        uniqueIndex('folders_share_token_idx').on(table.shareToken),
        // 한 사용자는 같은 원본 폴더의 복사본을 하나만 가진다.
        uniqueIndex('folders_user_id_source_folder_id_idx')
            .on(table.userId, table.sourceFolderId)
            .where(isNotNull(table.sourceFolderId)),
    ],
)

export type FolderRow = typeof folders.$inferSelect
