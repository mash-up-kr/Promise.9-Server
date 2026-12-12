import { Module } from '@nestjs/common'

import { UrlSecurityModule } from '../../common/security/url-security/url-security.module'
import { DatabaseModule } from '../../config/database/database.module'
import { EmailModule } from '../../infrastructure/email/email.module'
import { PushModule } from '../../infrastructure/push/push.module'
import { AiModule } from '../ai/ai.module'
import { AuthModule } from '../auth/auth.module'
import { ImageColorModule } from '../image-color/image-color.module'

import { LinkAnalysisQueueConsumer } from './analysis/link-analysis.consumer'
import { LinkAnalysisDispatcher } from './analysis/link-analysis.dispatcher'
import { LinkAnalysisQueuePublisher } from './analysis/link-analysis.publisher'
import { LinkAnalysisService } from './analysis/link-analysis.service'
import { LinkContentRefreshScheduler } from './analysis/link-content-refresh.scheduler'
import { LinkContentRefreshService } from './analysis/link-content-refresh.service'
import { LinkContentHtmlFetcher } from './content/html/link-content-html.fetcher'
import { LinkContentService } from './content/link-content.service'
import { TinyFishFetchClient } from './content/tinyfish/tinyfish-fetch.client'
import { YoutubeDataClient } from './content/youtube/youtube-data.client'
import { EmbeddingService } from './embedding/embedding.service'
import { RelatedLinkRepository } from './related/related-link.repository'
import { RelatedLinkService } from './related/related-link.service'
import { ReminderRepository } from './reminder/reminder.repository'
import { ReminderScheduler } from './reminder/reminder.scheduler'
import { ReminderService } from './reminder/reminder.service'
import { SearchRepository } from './search/search.repository'
import { SearchService } from './search/search.service'
import { LinkController } from './link.controller'
import { LinkRepository } from './link.repository'
import { LinkService } from './link.service'

@Module({
    imports: [
        DatabaseModule,
        AiModule,
        AuthModule,
        UrlSecurityModule,
        ImageColorModule,
        EmailModule,
        PushModule,
    ],
    controllers: [LinkController],
    providers: [
        LinkService,
        LinkRepository,
        EmbeddingService,
        SearchRepository,
        SearchService,
        LinkAnalysisService,
        LinkAnalysisDispatcher,
        LinkAnalysisQueuePublisher,
        LinkAnalysisQueueConsumer,
        LinkContentRefreshService,
        LinkContentRefreshScheduler,
        LinkContentService,
        LinkContentHtmlFetcher,
        TinyFishFetchClient,
        YoutubeDataClient,
        RelatedLinkRepository,
        RelatedLinkService,
        ReminderRepository,
        ReminderService,
        ReminderScheduler,
    ],
    exports: [LinkService, LinkRepository],
})
export class LinkModule {}
