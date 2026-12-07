import { ApiProperty } from '@nestjs/swagger'

import { DUPLICATE_LINK_MODES } from './folder.dto'

export class SaveSharedFolderDto {
    @ApiProperty({
        enum: DUPLICATE_LINK_MODES,
        required: false,
        default: 'skip',
        description:
            '이미 저장한 링크 처리. `skip`: 원래 폴더에 그대로 둠, `move`: 새 폴더로 옮김. 폴더 한도로 미분류에 저장할 때는 늘 건너뜀',
    })
    duplicateLinks?: (typeof DUPLICATE_LINK_MODES)[number]
}

export class SharedFolderSaveStatusResponseDto {
    @ApiProperty({ example: false, description: '공유한 본인인지' })
    isOwner!: boolean

    @ApiProperty({
        type: Number,
        nullable: true,
        example: null,
        description:
            '본인이면 원본 폴더 ID ([내 폴더에서 보기]용). 아니면 null',
    })
    folderId!: number | null

    @ApiProperty({
        type: Number,
        nullable: true,
        example: null,
        description: '이미 저장한 복사본 폴더 ID. 없으면 null',
    })
    savedFolderId!: number | null

    @ApiProperty({ example: 10, description: '공유 폴더의 링크 수' })
    linkCount!: number

    @ApiProperty({
        example: 2,
        description: '그중 이미 내 보관함에 저장한 링크 수',
    })
    duplicateLinkCount!: number

    @ApiProperty({
        example: false,
        description: '폴더가 이미 30개라 새 폴더를 만들 수 없는지',
    })
    folderLimitReached!: boolean
}

export class SaveSharedFolderResponseDto {
    @ApiProperty({
        type: Number,
        nullable: true,
        example: 123,
        description:
            '이동할 폴더 ID. 새 복사본, 이미 저장한 복사본, 본인이면 원본. 미분류에 저장했으면 null',
    })
    folderId!: number | null

    @ApiProperty({
        example: false,
        description: '공유한 본인이라 저장하지 않았는지',
    })
    isOwner!: boolean

    @ApiProperty({
        example: false,
        description: '이미 저장한 폴더라 새로 만들지 않았는지',
    })
    alreadySaved!: boolean

    @ApiProperty({
        example: false,
        description: '폴더 한도(30개)라 폴더 없이 링크만 미분류에 저장했는지',
    })
    savedToUnclassified!: boolean

    @ApiProperty({ example: 8, description: '새로 저장한 링크 수' })
    savedLinkCount!: number

    @ApiProperty({
        example: 2,
        description: '이미 저장해 둔 링크라 건너뛴 수',
    })
    skippedLinkCount!: number

    @ApiProperty({
        example: 0,
        description: '이미 저장해 둔 링크를 새 폴더로 옮긴 수 (`move` 일 때)',
    })
    movedLinkCount!: number
}
