import { Injectable } from '@nestjs/common'
import { and, eq, isNull, ne, sql } from 'drizzle-orm'

import { BaseException } from '../../common/exception/base.exception'
import { DatabaseService } from '../../config/database/database.service'
import { links } from '../link/link.schema'

import { FolderRow, folders } from './folder.schema'
import { FOLDER_ERROR } from './folder-error.constant'

// 폴더 부분 수정 시 반영할 컬럼 (undefined 필드는 호출부에서 제외한 뒤 넘긴다)
interface FolderChanges {
    name?: string
    color?: string
    updatedAt: Date
}

@Injectable()
export class FolderRepository {
    constructor(private readonly databaseService: DatabaseService) {}

    private get db() {
        return this.databaseService.db
    }

    async insert(values: { userId: number; name: string; color: string }) {
        const [row] = await this.throwOnDuplicateName(() =>
            this.db.insert(folders).values(values).returning(),
        )

        return row
    }

    // 유저 폴더 목록을 저장된 순서(sortOrder)대로 조회한다. 순서를 편집한 적이 없으면
    // sortOrder가 전부 null이라 NULLS LAST + createdAt 오름차순으로 생성순이 된다.
    // (id는 auto-key라 생성순과 일치하지만, 의미가 명확한 createdAt을 기준으로 삼고
    // createdAt 동률일 때만 id로 결정성을 보강한다.)
    listByUser(userId: number) {
        return this.db
            .select({
                id: folders.id,
                name: folders.name,
                color: folders.color,
                viewCount: folders.viewCount,
                shareToken: folders.shareToken,
                sharedAt: folders.sharedAt,
            })
            .from(folders)
            .where(eq(folders.userId, userId))
            .orderBy(
                sql`${folders.sortOrder} asc nulls last`,
                folders.createdAt,
                folders.id,
            )
    }

    // 폴더 순서를 통째로 다시 쓴다. 넘어온 orderedIds가 사용자 폴더 전체와 정확히
    // 일치할 때만 index 순서대로 sortOrder(0..n-1)를 부여한다. 조회·검증·갱신을 한
    // 트랜잭션으로 묶고 폴더 row를 FOR UPDATE로 잠가 동시 편집/생성 경합을 막는다.
    async reorder(userId: number, orderedIds: number[]) {
        await this.db.transaction(async (tx) => {
            const rows = await tx
                .select({ id: folders.id })
                .from(folders)
                .where(eq(folders.userId, userId))
                .for('update')

            const ownedIds = new Set(rows.map((row) => row.id))

            if (
                orderedIds.length !== ownedIds.size ||
                orderedIds.some((id) => !ownedIds.has(id))
            ) {
                throw new BaseException(FOLDER_ERROR.REORDER_MISMATCH)
            }

            for (const [index, id] of orderedIds.entries()) {
                await tx
                    .update(folders)
                    .set({ sortOrder: index })
                    .where(and(eq(folders.id, id), eq(folders.userId, userId)))
            }
        })
    }

    // 소유권 확인용 단건 조회 (없으면 undefined, 도메인 예외는 서비스가 담당).
    async findOwned(
        userId: number,
        folderId: number,
    ): Promise<FolderRow | undefined> {
        const [row] = await this.db
            .select()
            .from(folders)
            .where(and(eq(folders.id, folderId), eq(folders.userId, userId)))
            .limit(1)

        return row
    }

    // 공유 토큰으로 폴더를 찾는다. 토큰이 없거나 꺼졌으면 undefined.
    async findByShareToken(token: string): Promise<FolderRow | undefined> {
        const [row] = await this.db
            .select()
            .from(folders)
            .where(
                and(eq(folders.shareToken, token), isNull(folders.deletedAt)),
            )
            .limit(1)

        return row
    }

    // 활성 폴더(deleted_at IS NULL) 중 동일 이름이 있는지 조회한다 (rename 시 자기 자신 제외).
    async findActiveByName(
        userId: number,
        name: string,
        excludeFolderId?: number,
    ): Promise<Pick<FolderRow, 'id'> | undefined> {
        const conditions = [
            eq(folders.userId, userId),
            eq(folders.name, name),
            isNull(folders.deletedAt),
        ]

        if (excludeFolderId !== undefined) {
            conditions.push(ne(folders.id, excludeFolderId))
        }

        const [row] = await this.db
            .select({ id: folders.id })
            .from(folders)
            .where(and(...conditions))
            .limit(1)

        return row
    }

    async update(userId: number, folderId: number, changes: FolderChanges) {
        const [row] = await this.throwOnDuplicateName(() =>
            this.db
                .update(folders)
                .set(changes)
                .where(
                    and(eq(folders.id, folderId), eq(folders.userId, userId)),
                )
                .returning(),
        )

        return row
    }

    // 링크의 미분류 이동과 폴더 삭제를 하나의 트랜잭션으로 묶고, 폴더 row를
    // FOR UPDATE로 잠가 삭제 도중 같은 폴더로 링크가 새로 유입되는 경합을 막는다.
    async removeAndUnassignLinks(userId: number, folderId: number) {
        await this.db.transaction(async (tx) => {
            const [folder] = await tx
                .select({ id: folders.id })
                .from(folders)
                .where(
                    and(eq(folders.id, folderId), eq(folders.userId, userId)),
                )
                .for('update')
                .limit(1)

            if (!folder) {
                throw new BaseException(FOLDER_ERROR.NOT_FOUND)
            }

            // 링크 자체는 삭제하지 않고 소속만 해제해 활성 미분류 링크로 유지한다.
            await tx
                .update(links)
                .set({
                    folderId: null,
                    updatedAt: new Date(),
                })
                .where(
                    and(
                        eq(links.folderId, folderId),
                        eq(links.userId, userId),
                        isNull(links.deletedAt),
                    ),
                )

            await tx
                .delete(folders)
                .where(
                    and(eq(folders.id, folderId), eq(folders.userId, userId)),
                )
        })
    }

    // 아직 공유 중이 아닌 폴더에만 토큰을 넣는다. 동시에 두 번 켜져도 먼저 들어간 토큰이 남도록
    // share_token IS NULL 조건을 건다. 이미 넣어졌으면 undefined 를 돌려준다.
    async setShareToken(userId: number, folderId: number, token: string) {
        const now = new Date()
        const [row] = await this.db
            .update(folders)
            .set({ shareToken: token, sharedAt: now, updatedAt: now })
            .where(
                and(
                    eq(folders.id, folderId),
                    eq(folders.userId, userId),
                    isNull(folders.shareToken),
                ),
            )
            .returning()

        return row
    }

    // 공유를 끈다. 토큰을 지우므로 예전 공유 링크는 바로 열리지 않는다.
    async clearShareToken(userId: number, folderId: number) {
        await this.db
            .update(folders)
            .set({ shareToken: null, sharedAt: null, updatedAt: new Date() })
            .where(and(eq(folders.id, folderId), eq(folders.userId, userId)))
    }

    // 동시 요청 경합으로 unique index를 위반할 때 나는 23505를 도메인 예외로 변환한다.
    private async throwOnDuplicateName<T>(run: () => Promise<T>): Promise<T> {
        try {
            return await run()
        } catch (error) {
            if (
                error instanceof Error &&
                'code' in error &&
                error.code === '23505'
            ) {
                throw new BaseException(FOLDER_ERROR.NAME_DUPLICATE)
            }
            throw error
        }
    }
}
