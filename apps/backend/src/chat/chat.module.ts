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
import { ModelHealth } from "./routing/model-health";
import { ChatProject } from "./project.entity";
import { ChatLibraryItem } from "./library-item.entity";
import { WorkspaceRecord } from "./workspace/workspace-record.entity";
import { WorkspaceService } from "./workspace/workspace.service";
import { TrashService } from "./workspace/trash.service";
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
import { ConversationStateService } from "./workspace/conversation-state.service";
import { RemoteService } from "./remote/remote.service";
import { RemoteController } from "./remote/remote.controller";
import { ShareController } from "./share/share.controller";
import { FactCheckService } from "./fact-check/fact-check.service";
import { RecallService } from "./recall/recall.service";
import { SandboxService } from "./sandbox/sandbox.service";
import { BrowserService } from "./agent/browser.service";
import { CanvasService } from "./canvas/canvas.service";
import { TextHelpService } from "./canvas/text-help.service";
import { MeetingsService } from "./meetings/meetings.service";
import { CanvasController } from "./canvas/canvas.controller";
import { KnowledgeService } from "./knowledge/knowledge.service";
import { SkillsController } from "./skills/skills.controller";
import { SkillsService } from "./skills/skills.service";
import { KnowledgeController } from "./knowledge/knowledge.controller";
import { KnowledgeChunk, KnowledgeSource } from "./knowledge/knowledge.entity";
import { InternalWorkersController } from "../temporal/internal-workers.controller";
import { WorkerTokenGuard } from "../temporal/worker-token.guard";
import { AiGatewayClient } from "./gateway/ai-gateway.client";
import { ChatArtifact, ChatArtifactVersion } from "./artifacts/artifact.entity";
import { HandoffController } from "./handoff/handoff.controller";
import { ChatHandoff } from "./handoff/handoff.entity";
import { HandoffService } from "./handoff/handoff.service";
import { ArtifactsController } from "./artifacts/artifacts.controller";
import { ArtifactsService } from "./artifacts/artifacts.service";
import { OwnKeysController } from "./own-keys/own-keys.controller";
import { OwnKeysService } from "./own-keys/own-keys.service";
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
      ChatArtifact,
      ChatArtifactVersion,
      ChatHandoff,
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
    ArtifactsService,
    MapsService,
    LiveDataService,
    WebSearchService,
    FalService,
    PricingService,
    ModelHealth,
    WorkspaceService,
    TrashService,
    VoiceService,
    LanguageProfileService,
    LiveVoiceService,
    ScheduledService,
    ShareService,
    RemoteService,
    HandoffService,
    ConversationStateService,
    FactCheckService,
    RecallService,
    SandboxService,
    BrowserService,
    CanvasService,
    MeetingsService,
    TextHelpService,
    KnowledgeService,
    SkillsService,
    AiGatewayClient,
    OwnKeysService,
    WorkerTokenGuard,
  ],
  controllers: [
    SkillsController,
    OwnKeysController,
    WorkspaceController,
    MediaController,
    ArtifactsController,
    MapsController,
    ChatController,
    VoiceController,
    ShareController,
    RemoteController,
    HandoffController,
    KnowledgeController,
    CanvasController,
    InternalWorkersController,
  ],
  exports: [
    ArtifactsService,
    ChatService,
    AiGatewayClient,
    FalService,
    PricingService,
    WorkspaceService,
    TrashService,
    ScheduledService,
    ShareService,
    RemoteService,
    HandoffService,
    ConversationStateService,
    FactCheckService,
    RecallService,
    VoiceService,
    LanguageProfileService,
    LiveVoiceService,
    MapsService,
    SkillsService,
    MeetingsService,
    TextHelpService,
    OwnKeysService,
  ],
})
export class ChatModule {}
