import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ConfigModule } from "@nestjs/config";
import { Message } from "./message.entity";
import { Conversation } from "./conversation.entity";
import { UsersModule } from "../users/users.module";
import { ChatController } from "./chat.controller";
import { CHAT_RUNTIME } from "./chat-runtime";
import { ChatService } from "./chat.service";
import { FalService } from "./fal.service";
import { PricingService } from "./pricing.service";
import { ChatProject } from "./project.entity";
import { ChatLibraryItem } from "./library-item.entity";
import { WorkspaceRecord } from "./workspace/workspace-record.entity";
import { WorkspaceService } from "./workspace/workspace.service";
import { WorkspaceController } from "./workspace/workspace.controller";

import { VoiceController } from "./voice/voice.controller";
import { VoiceService } from "./voice/voice.service";
import { LiveVoiceService } from "./voice/live.service";
import { LanguageProfileService } from "./language/language-profile.service";
import { IntegrationsModule } from "../integrations/integrations.module";
import { GeneratedMedia } from "./media/generated-media.entity";
import { MediaService } from "./media/media.service";
import { MediaController } from "./media/media.controller";
import { MapsService } from "./maps/maps.service";
import { LiveDataService } from "./live-data/live-data.service";
import { WebSearchService } from "./web/web-search.service";
import { MapsController } from "./maps/maps.controller";
import { ScheduledService } from "./scheduled/scheduled.service";
import { ShareService } from "./share/share.service";
import { ShareController } from "./share/share.controller";
import { FactCheckService } from "./fact-check/fact-check.service";
import { RecallService } from "./recall/recall.service";
import { SandboxService } from "./sandbox/sandbox.service";
import { BrowserService } from "./agent/browser.service";
import { CanvasService } from "./canvas/canvas.service";
import { CanvasController } from "./canvas/canvas.controller";
import { KnowledgeService } from "./knowledge/knowledge.service";
import { SkillsController } from "./skills/skills.controller";
import { SkillsService } from "./skills/skills.service";
import { KnowledgeController } from "./knowledge/knowledge.controller";
import { KnowledgeChunk, KnowledgeSource } from "./knowledge/knowledge.entity";
import { InternalWorkersController } from "../temporal/internal-workers.controller";
import { WorkerTokenGuard } from "../temporal/worker-token.guard";
import { AiGatewayClient } from "./gateway/ai-gateway.client";
@Module({
  imports: [
    ConfigModule,
    UsersModule,
    IntegrationsModule,
    TypeOrmModule.forFeature([
      Message,
      Conversation,
      ChatProject,
      ChatLibraryItem,
      WorkspaceRecord,
      GeneratedMedia,
      KnowledgeSource,
      KnowledgeChunk,
    ]),
  ],
  providers: [
    ChatService,
    { provide: CHAT_RUNTIME, useExisting: ChatService },
    MediaService,
    MapsService,
    LiveDataService,
    WebSearchService,
    FalService,
    PricingService,
    WorkspaceService,
    VoiceService,
    LanguageProfileService,
    LiveVoiceService,
    ScheduledService,
    ShareService,
    FactCheckService,
    RecallService,
    SandboxService,
    BrowserService,
    CanvasService,
    KnowledgeService,
    SkillsService,
    AiGatewayClient,
    WorkerTokenGuard,
  ],
  controllers: [
    SkillsController,
    WorkspaceController,
    MediaController,
    MapsController,
    ChatController,
    VoiceController,
    ShareController,
    KnowledgeController,
    CanvasController,
    InternalWorkersController,
  ],
  exports: [
    ChatService,
    AiGatewayClient,
    FalService,
    PricingService,
    WorkspaceService,
    ScheduledService,
    ShareService,
    FactCheckService,
    RecallService,
    VoiceService,
    LanguageProfileService,
    LiveVoiceService,
    MapsService,
    SkillsService,
  ],
})
export class ChatModule {}
