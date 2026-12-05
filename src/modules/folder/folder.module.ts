import { Module } from '@nestjs/common'

import { DatabaseModule } from '../../config/database/database.module'
import { AuthModule } from '../auth/auth.module'
import { LinkModule } from '../link/link.module'

import { FolderController } from './folder.controller'
import { FolderRepository } from './folder.repository'
import { FolderService } from './folder.service'
import { SharedFolderController } from './shared-folder.controller'
import { SharedFolderRepository } from './shared-folder.repository'
import { SharedFolderService } from './shared-folder.service'

@Module({
    imports: [DatabaseModule, LinkModule, AuthModule],
    controllers: [FolderController, SharedFolderController],
    providers: [
        FolderService,
        FolderRepository,
        SharedFolderService,
        SharedFolderRepository,
    ],
})
export class FolderModule {}
