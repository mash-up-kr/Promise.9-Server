import { Injectable } from '@nestjs/common'

import { BaseException } from '../../common/exception/base.exception'
import { LinkService } from '../link/link.service'

import { SaveSharedFolderInput } from './dto/folder.dto'
import { FOLDER_MAX_COUNT } from './folder.constants'
import { FolderRepository } from './folder.repository'
import { FolderRow } from './folder.schema'
import { FOLDER_ERROR } from './folder-error.constant'
import { SharedFolderRepository } from './shared-folder.repository'

// 분석이 끝난 링크는 요약과 태그를 그대로 복사하고, 그렇지 않은 링크만 다시 분석한다.
const ANALYZED_STATUSES = new Set(['SUCCESS', 'NEEDS_REVIEW'])

export interface SaveStatusResponse {
    isOwner: boolean
    folderId: number | null
    savedFolderId: number | null
    linkCount: number
    duplicateLinkCount: number
    folderLimitReached: boolean
}

export interface SaveSharedFolderResponse {
    folderId: number | null
    isOwner: boolean
    alreadySaved: boolean
    savedToUnclassified: boolean
    savedLinkCount: number
    skippedLinkCount: number
    movedLinkCount: number
}

// 공유 폴더를 받은 사람이 자기 보관함으로 가져가는 기능. 공유 정책서 v2 의 예외 규칙을
// 차례로 확인한다: 토큰, 공유한 본인, 이미 저장, 폴더 한도, 겹치는 링크.
@Injectable()
export class SharedFolderService {
    constructor(
        private readonly folderRepository: FolderRepository,
        private readonly sharedFolderRepository: SharedFolderRepository,
        private readonly linkService: LinkService,
    ) {}

    // 저장 버튼을 누르기 전에 띄울 다이얼로그를 고르는 데 쓰는 값.
    async getSaveStatus(
        userId: number,
        token: string,
    ): Promise<SaveStatusResponse> {
        const source = await this.findSource(token)
        const isOwner = source.userId === userId

        const [savedFolderId, counts, folderCount] = await Promise.all([
            isOwner
                ? undefined
                : this.sharedFolderRepository.findCopy(userId, source.id),
            this.sharedFolderRepository.countLinks(userId, source),
            this.sharedFolderRepository.countFolders(userId),
        ])

        return {
            isOwner,
            folderId: isOwner ? source.id : null,
            savedFolderId: savedFolderId ?? null,
            linkCount: counts.linkCount,
            duplicateLinkCount: isOwner ? 0 : counts.duplicateLinkCount,
            folderLimitReached: folderCount >= FOLDER_MAX_COUNT,
        }
    }

    async save(
        userId: number,
        token: string,
        input: SaveSharedFolderInput,
    ): Promise<SaveSharedFolderResponse> {
        const source = await this.findSource(token)

        if (source.userId === userId) {
            return {
                folderId: source.id,
                isOwner: true,
                alreadySaved: false,
                savedToUnclassified: false,
                savedLinkCount: 0,
                skippedLinkCount: 0,
                movedLinkCount: 0,
            }
        }

        const { copiedLinks, ...result } =
            await this.sharedFolderRepository.saveCopy(
                userId,
                source,
                input.duplicateLinks,
            )

        const needsAnalysis = copiedLinks
            .filter((link) => !ANALYZED_STATUSES.has(link.aiSummaryStatus))
            .map(({ linkId, url }) => ({ linkId, url }))
        if (needsAnalysis.length > 0) {
            this.linkService.analyzeCopiedLinks(userId, needsAnalysis)
        }

        return { ...result, isOwner: false }
    }

    private async findSource(token: string): Promise<FolderRow> {
        const folder = await this.folderRepository.findByShareToken(token)

        if (!folder) {
            throw new BaseException(FOLDER_ERROR.SHARE_NOT_FOUND)
        }

        return folder
    }
}
