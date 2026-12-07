import {
    Body,
    Controller,
    Get,
    HttpCode,
    Param,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { AuthUser, JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { ZodValidationPipe } from '../../common/pipe/zod-validation.pipe'

import {
    SaveSharedFolderInput,
    saveSharedFolderSchema,
    SharedFolderQueryInput,
    sharedFolderQuerySchema,
} from './dto/folder.dto'
import { FolderService } from './folder.service'
import {
    ApiGetSharedFolder,
    ApiGetSharedFolderSaveStatus,
    ApiSaveSharedFolder,
} from './folder.share.swagger'
import { SharedFolderService } from './shared-folder.service'

// 읽기는 로그인 없이 열리고, 공유 토큰을 아는 사람만 폴더를 읽는다.
// 내 보관함으로 저장하는 경로와 저장 전 상태는 로그인이 필요하다.
@ApiTags('Folder')
@Controller('shared-folders')
export class SharedFolderController {
    constructor(
        private readonly folderService: FolderService,
        private readonly sharedFolderService: SharedFolderService,
    ) {}

    @Get(':shareToken')
    @ApiGetSharedFolder()
    get(
        @Param('shareToken') shareToken: string,
        @Query(new ZodValidationPipe(sharedFolderQuerySchema))
        query: SharedFolderQueryInput,
    ) {
        return this.folderService.getShared(shareToken, query)
    }

    @Get(':shareToken/save-status')
    @ApiBearerAuth()
    @UseGuards(JwtAuthGuard)
    @ApiGetSharedFolderSaveStatus()
    getSaveStatus(
        @CurrentUser() user: AuthUser,
        @Param('shareToken') shareToken: string,
    ) {
        return this.sharedFolderService.getSaveStatus(user.userId, shareToken)
    }

    @Post(':shareToken/save')
    @HttpCode(200)
    @ApiBearerAuth()
    @UseGuards(JwtAuthGuard)
    @ApiSaveSharedFolder()
    save(
        @CurrentUser() user: AuthUser,
        @Param('shareToken') shareToken: string,
        @Body(new ZodValidationPipe(saveSharedFolderSchema))
        body: SaveSharedFolderInput,
    ) {
        return this.sharedFolderService.save(user.userId, shareToken, body)
    }
}
