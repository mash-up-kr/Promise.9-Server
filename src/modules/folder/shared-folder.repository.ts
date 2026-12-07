import { Injectable } from '@nestjs/common'
import { and, asc, count, eq, inArray, isNull, ne } from 'drizzle-orm'

import {
    DatabaseService,
    DbExecutor,
} from '../../config/database/database.service'
import { links } from '../link/link.schema'
import { tags } from '../link/tag.schema'

import { DuplicateLinkMode } from './dto/folder.dto'
import { ANALYZED_LINK_STATUSES } from './folder.constants'
import { FolderRepository } from './folder.repository'
import { FolderRow, folders } from './folder.schema'

// 한 번에 넣는 링크 수. postgres 인자 한도(65535)를 넘지 않게 나눠 넣는다.
const INSERT_CHUNK_SIZE = 500

// 복사하는 링크 열. 메모, 리마인드, 즐겨찾기, 열어 본 시각은 공유한 사람의 개인 정보라 뺀다.
const copiedLinkColumns = {
    id: links.id,
    originalUrl: links.originalUrl,
    normalizedUrl: links.normalizedUrl,
    finalUrl: links.finalUrl,
    domain: links.domain,
    title: links.title,
    customTitle: links.customTitle,
    metadata: links.metadata,
    aiSummary: links.aiSummary,
    aiSummaryStatus: links.aiSummaryStatus,
    embedding: links.embedding,
    contentRefreshDueAt: links.contentRefreshDueAt,
}

type SourceLink = {
    [K in keyof typeof copiedLinkColumns]: (typeof links.$inferSelect)[K]
}

export type SaveSource = Pick<FolderRow, 'id' | 'userId' | 'name' | 'color'>

export interface CopiedLink {
    linkId: number
    url: string
    aiSummaryStatus: string
}

export interface SaveCopyResult {
    folderId: number | null
    alreadySaved: boolean
    savedToUnclassified: boolean
    savedLinkCount: number
    skippedLinkCount: number
    movedLinkCount: number
    copiedLinks: CopiedLink[]
}

// 공유 폴더를 받은 사람의 보관함에 복사한다. 원본과는 sourceFolderId 로만 이어지고
// 이후 원본이 바뀌어도 복사본은 그대로다.
@Injectable()
export class SharedFolderRepository {
    constructor(
        private readonly databaseService: DatabaseService,
        private readonly folderRepository: FolderRepository,
    ) {}

    private get db() {
        return this.databaseService.db
    }

    // 이 사용자가 이미 만든 복사본 폴더 ID. 없으면 undefined.
    async findCopy(
        userId: number,
        sourceFolderId: number,
        executor: DbExecutor = this.db,
    ): Promise<number | undefined> {
        const [row] = await executor
            .select({ id: folders.id })
            .from(folders)
            .where(
                and(
                    eq(folders.userId, userId),
                    eq(folders.sourceFolderId, sourceFolderId),
                    isNull(folders.deletedAt),
                ),
            )
            .limit(1)

        return row?.id
    }

    // 원본 폴더의 활성 링크 수와 그중 이 사용자가 이미 저장한 링크 수.
    async countLinks(userId: number, source: SaveSource) {
        const sourceUrls = this.db
            .select({ normalizedUrl: links.normalizedUrl })
            .from(links)
            .where(this.sourceLinksOf(source))

        const [[total], [duplicate]] = await Promise.all([
            this.db
                .select({ value: count() })
                .from(links)
                .where(this.sourceLinksOf(source)),
            this.db
                .select({ value: count() })
                .from(links)
                .where(
                    and(
                        eq(links.userId, userId),
                        isNull(links.deletedAt),
                        inArray(links.normalizedUrl, sourceUrls),
                    ),
                ),
        ])

        return {
            linkCount: total.value,
            duplicateLinkCount: duplicate.value,
        }
    }

    async countFolders(userId: number): Promise<number> {
        const [row] = await this.db
            .select({ value: count() })
            .from(folders)
            .where(and(eq(folders.userId, userId), isNull(folders.deletedAt)))

        return row.value
    }

    // 회원 row 를 잠근 한 트랜잭션에서 저장 여부 확인, 폴더 만들기, 링크와 태그 복사를 한다.
    // 같은 사용자의 연속 요청은 잠금에서 줄을 서므로 두 번째 요청은 기존 복사본을 돌려받는다.
    saveCopy(
        userId: number,
        source: SaveSource,
        mode: DuplicateLinkMode,
    ): Promise<SaveCopyResult> {
        return this.db.transaction(async (tx) => {
            const { limitReached } =
                await this.folderRepository.lockFolderCount(tx, userId, false)

            const existing = await this.findCopy(userId, source.id, tx)
            if (existing !== undefined) {
                return emptyResult(existing, { alreadySaved: true })
            }

            const sourceLinks = await tx
                .select(copiedLinkColumns)
                .from(links)
                .where(this.sourceLinksOf(source))
                .orderBy(asc(links.createdAt), asc(links.id))
            const duplicates = await this.findDuplicates(
                tx,
                userId,
                sourceLinks,
            )
            const fresh = sourceLinks.filter(
                (link) => !duplicates.has(link.normalizedUrl),
            )

            const folderId = limitReached
                ? null
                : await this.insertCopyFolder(tx, userId, source)
            const moveDuplicates = folderId !== null && mode === 'move'

            if (moveDuplicates && duplicates.size > 0) {
                await tx
                    .update(links)
                    .set({ folderId, updatedAt: new Date() })
                    .where(inArray(links.id, [...duplicates.values()]))
            }

            const copiedLinks = await this.insertLinks(
                tx,
                userId,
                folderId,
                fresh,
            )

            return {
                folderId,
                alreadySaved: false,
                savedToUnclassified: limitReached,
                savedLinkCount: copiedLinks.length,
                skippedLinkCount: moveDuplicates ? 0 : duplicates.size,
                movedLinkCount: moveDuplicates ? duplicates.size : 0,
                copiedLinks,
            }
        })
    }

    private sourceLinksOf(source: SaveSource) {
        return and(
            eq(links.userId, source.userId),
            eq(links.folderId, source.id),
            isNull(links.deletedAt),
        )
    }

    // 원본 링크 중 이 사용자가 이미 저장한 것. normalizedUrl 별 내 링크 ID 를 돌려준다.
    private async findDuplicates(
        tx: DbExecutor,
        userId: number,
        sourceLinks: SourceLink[],
    ): Promise<Map<string, number>> {
        const duplicates = new Map<string, number>()

        for (const chunk of chunks(sourceLinks)) {
            const rows = await tx
                .select({ id: links.id, normalizedUrl: links.normalizedUrl })
                .from(links)
                .where(
                    and(
                        eq(links.userId, userId),
                        isNull(links.deletedAt),
                        inArray(
                            links.normalizedUrl,
                            chunk.map((link) => link.normalizedUrl),
                        ),
                    ),
                )
            for (const row of rows) duplicates.set(row.normalizedUrl, row.id)
        }

        return duplicates
    }

    private async insertCopyFolder(
        tx: DbExecutor,
        userId: number,
        source: SaveSource,
    ): Promise<number> {
        const [row] = await tx
            .insert(folders)
            .values({
                userId,
                name: source.name,
                color: source.color,
                sourceFolderId: source.id,
            })
            .returning({ id: folders.id })

        return row.id
    }

    // 원본 순서(저장한 순)대로 넣어 복사본에서도 같은 순서로 보이게 하고, 태그는 사용자가
    // 직접 단 것을 빼고 AI 와 규칙으로 붙은 것만 복사한다.
    private async insertLinks(
        tx: DbExecutor,
        userId: number,
        folderId: number | null,
        sourceLinks: SourceLink[],
    ): Promise<CopiedLink[]> {
        const copied: CopiedLink[] = []

        for (const chunk of chunks(sourceLinks)) {
            const rows = await tx
                .insert(links)
                .values(
                    // 분석이 끝나지 않은 링크는 다시 분석하므로 실패 상태를 물려받지 않게 PENDING 으로 넣는다.
                    chunk.map(({ id: _sourceId, ...link }) => ({
                        ...link,
                        userId,
                        folderId,
                        ...(!ANALYZED_LINK_STATUSES.has(
                            link.aiSummaryStatus,
                        ) && { aiSummaryStatus: 'PENDING' }),
                    })),
                )
                .returning({
                    id: links.id,
                    normalizedUrl: links.normalizedUrl,
                    originalUrl: links.originalUrl,
                    aiSummaryStatus: links.aiSummaryStatus,
                })
            const copyIdByUrl = new Map(
                rows.map((row) => [row.normalizedUrl, row.id]),
            )
            await this.copyTags(tx, userId, chunk, copyIdByUrl)
            copied.push(
                ...rows.map((row) => ({
                    linkId: row.id,
                    url: row.originalUrl,
                    aiSummaryStatus: row.aiSummaryStatus,
                })),
            )
        }

        return copied
    }

    private async copyTags(
        tx: DbExecutor,
        userId: number,
        sourceLinks: SourceLink[],
        copyIdByUrl: Map<string, number>,
    ) {
        const sourceIdToUrl = new Map(
            sourceLinks.map((link) => [link.id, link.normalizedUrl]),
        )
        const sourceTags = await tx
            .select({
                linkId: tags.linkId,
                name: tags.name,
                normalizedName: tags.normalizedName,
                sourceType: tags.sourceType,
                sortOrder: tags.sortOrder,
            })
            .from(tags)
            .where(
                and(
                    inArray(tags.linkId, [...sourceIdToUrl.keys()]),
                    ne(tags.sourceType, 'user'),
                ),
            )

        const values = sourceTags.flatMap(({ linkId, ...tag }) => {
            const copyId = copyIdByUrl.get(sourceIdToUrl.get(linkId) ?? '')
            return copyId === undefined
                ? []
                : [{ ...tag, userId, linkId: copyId }]
        })

        if (values.length > 0) {
            await tx.insert(tags).values(values)
        }
    }
}

function emptyResult(
    folderId: number,
    flags: Pick<SaveCopyResult, 'alreadySaved'>,
): SaveCopyResult {
    return {
        folderId,
        ...flags,
        savedToUnclassified: false,
        savedLinkCount: 0,
        skippedLinkCount: 0,
        movedLinkCount: 0,
        copiedLinks: [],
    }
}

function chunks<T>(items: T[]): T[][] {
    const result: T[][] = []
    for (let i = 0; i < items.length; i += INSERT_CHUNK_SIZE) {
        result.push(items.slice(i, i + INSERT_CHUNK_SIZE))
    }
    return result
}
