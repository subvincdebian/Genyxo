import { isUUID } from "class-validator";
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  Optional,
} from "@nestjs/common";
import { plainToInstance, type ClassConstructor } from "class-transformer";
import { validate } from "class-validator";
import type { FastifyReply } from "fastify";
import { IntegrationsService } from "../../integrations/integrations.service";
import { IntegrationToolsService } from "../../integrations/integration-tools.service";
import { artifactIdOf } from "../artifacts/artifact-kinds";
import { ArtifactsService } from "../artifacts/artifacts.service";
import { ChatController } from "../chat.controller";
import { ChatService } from "../chat.service";
import { contextBudget } from "../context/context-budget";
import { StreamMessageDto } from "../dto/stream-message.dto";
import { nativeModelCatalog } from "../native-reconciliation/native-model-catalog";
import { PricingService } from "../pricing.service";
import type { MessageMeta } from "../message.entity";
import {
  DraftPlaceDto,
  OpenChatDto,
  SaveDraftDto,
} from "../handoff/handoff.dto";
import { HandoffService } from "../handoff/handoff.service";
import { TextHelpDto } from "../canvas/text-help.dto";
import { UserLimits } from "../../common/limits/user-limits.service";
import { AI_HELP_LIMIT, AI_LIMIT, MEETING_LIMIT } from "../ai-limits";
import { mediaLink } from "../media/media-link";
import { TextHelpService } from "../canvas/text-help.service";
import { MeetingPartDto, MeetingSummaryDto } from "../meetings/meetings.dto";
import { MeetingsService } from "../meetings/meetings.service";
import { AUTO_MODEL } from "../routing/model-router";
import { VoiceController } from "../voice/voice.controller";
import { SpeakVoiceDto, TranscribeVoiceDto } from "../voice/voice.dto";
import { ShareService } from "../share/share.service";
import { RemoteService } from "../remote/remote.service";
import { ConversationStateService } from "../workspace/conversation-state.service";
import { WorkspaceController } from "../workspace/workspace.controller";
import { CANONICAL_NATIVE_ACCOUNT_ORIGIN } from "../../auth/native-desktop/real-native-account.module";
import {
  EnableSkillDto,
  InstallSkillDto,
  RemoveSkillDto,
  SkillCatalogDto,
  SkillDetailDto,
  SkillsController,
} from "../skills/skills.controller";
import {
  ExportDto,
  OwnerProofDto,
  UsageReportDto,
} from "../../account-data/account-data.controller";
import { AccountDataService } from "../../account-data/account-data.service";
import { AccountDeletionService } from "../../account-data/account-deletion.service";
import { BillingService } from "../../billing/billing.service";
import { InvoicesService } from "../../invoices/invoices.service";
import { NotificationsService } from "../../notifications/notifications.service";
import { InteractionSettingsDto } from "../../profile/dto/interaction-settings.dto";
import { TransactionsQueryDto } from "../../profile/dto/transactions-query.dto";
import { UpdateProfileDto } from "../../profile/dto/update-profile.dto";
import { ProfileService } from "../../profile/profile.service";
import { UsersService } from "../../users/users.service";
import { OwnProviderDto, SaveOwnKeyDto } from "../own-keys/own-keys.controller";
import { OwnKeysService } from "../own-keys/own-keys.service";
import type { NativeWorkspaceOperation } from "./native-workspace-routes";

type Input = Record<string, unknown>;
type Caller = { user: { id: number }; headers: Record<string, never> };
type Handler = (caller: Caller, input: Input) => Promise<unknown>;

const AI_OPERATIONS: ReadonlySet<string> = new Set([
  "text-help",
  "meeting-part",
  "meeting-summary",
  "voice-transcribe",
  "voice-speak",
  "conversations-compact",
]);
const MEDIA_PATH = "/api/chat/media/";
export const NATIVE_HISTORY_PAGE = 50;
const MAX_NATIVE_FILE = 5_500_000;

function identifier(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new BadRequestException("invalid_id");
  return value;
}

function pick(input: Input, keys: readonly string[]): Input {
  const unknown = Object.keys(input).find((key) => !keys.includes(key));
  if (unknown) throw new BadRequestException("unexpected_field");
  return Object.fromEntries(
    keys.filter((key) => input[key] !== undefined).map((k) => [k, input[k]]),
  );
}

function project(row: object, keys: readonly string[]): Input {
  const source = row as Input;
  return Object.fromEntries(keys.map((key) => [key, source[key] ?? null]));
}

const conversationFields = [
  "id",
  "title",
  "projectId",
  "pinnedAt",
  "archivedAt",
  "lastActivityAt",
  "snippet",
] as const;
const messageFields = [
  "id",
  "sender",
  "content",
  "model",
  "type",
  "createdAt",
  "activity",
  "sources",
  "requestId",
] as const;
const projectFields = [
  "id",
  "name",
  "instructions",
  "files",
  "icon",
  "color",
  "pinnedAt",
  "archivedAt",
  "unread",
  "muted",
  "repository",
  "createdAt",
  "updatedAt",
] as const;
const libraryFields = [
  "id",
  "name",
  "type",
  "url",
  "isFavorite",
  "folderId",
  "conversationId",
  "createdAt",
] as const;
const memoryFields = [
  "id",
  "content",
  "enabled",
  "projectId",
  "createdAt",
  "updatedAt",
] as const;
const preferenceFields = [
  "timezone",
  "memory",
  "customInstructions",
  "responseLanguage",
  "sidebar",
  "sections",
  "instructionSets",
  "tools",
  "sites",
  "defaultModel",
] as const;
const taskInputFields = [
  "title",
  "prompt",
  "model",
  "timezone",
  "repeat",
  "time",
  "date",
  "status",
  "projectId",
  "newChat",
  "notify",
] as const;

const skillFields = [
  "id",
  "name",
  "description",
  "instructions",
  "model",
  "version",
  "isPublic",
] as const;
const interactionFields = [
  "voice",
  "callLanguage",
  "dictationEnabled",
  "handoff",
  "notifications",
  "shortcuts",
] as const;
const purchaseFields = [
  "id",
  "pack",
  "credits",
  "amount",
  "currency",
  "status",
  "method",
  "reference",
  "createdAt",
] as const;
const connectionFields = [
  "id",
  "pluginId",
  "name",
  "endpoint",
  "hasCredentials",
] as const;

export async function validated<T extends object>(
  type: ClassConstructor<T>,
  input: Input,
): Promise<T> {
  const dto = plainToInstance(type, input);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  if (errors.length) throw new BadRequestException("invalid_request");
  return dto;
}

@Injectable()
export class NativeWorkspaceOperations {
  private readonly handlers: Record<NativeWorkspaceOperation, Handler>;

  private readonly spent = new Map<string, { until: number; count: number }>();

  constructor(
    private readonly chat: ChatController,
    private readonly workspace: WorkspaceController,
    private readonly voice: VoiceController,
    private readonly pricing: PricingService,
    private readonly integrations: IntegrationsService,
    private readonly skills: SkillsController,
    private readonly chats: ChatService,
    private readonly states: ConversationStateService,
    private readonly shares: ShareService,
    private readonly remote: RemoteService,
    private readonly users: UsersService,
    private readonly profile: ProfileService,
    private readonly billing: BillingService,
    private readonly invoices: InvoicesService,
    private readonly notifications: NotificationsService,
    private readonly data: AccountDataService,
    private readonly deletion: AccountDeletionService,
    private readonly artifacts: ArtifactsService,
    private readonly texts: TextHelpService,
    private readonly meetings: MeetingsService,
    private readonly handoff: HandoffService,
    private readonly ownKeys: OwnKeysService,
    private readonly plugins: IntegrationToolsService,
    @Optional() private readonly limits?: UserLimits,
  ) {
    this.handlers = {
      "models-list": async () => this.models(),
      "keys-list": async (caller, input) => {
        pick(input, []);
        return this.ownKeys.list(caller.user.id);
      },
      "keys-save": async (caller, input) => {
        const { provider: id, ...rest } = pick(input, [
          "provider",
          "apiKey",
          "address",
          "models",
        ]);
        const { provider } = await validated(OwnProviderDto, { provider: id });
        const key = await validated(SaveOwnKeyDto, rest);
        this.spend("own-key", caller.user.id, 10);
        return this.ownKeys.save(caller.user.id, provider, key.apiKey, key);
      },
      "keys-refresh": async (caller, input) => {
        const { provider } = await validated(OwnProviderDto, input);
        this.spend("own-key", caller.user.id, 10);
        return this.ownKeys.refresh(caller.user.id, provider);
      },
      "keys-delete": async (caller, input) => {
        const { provider } = await validated(OwnProviderDto, input);
        return this.ownKeys.remove(caller.user.id, provider);
      },
      "conversations-list": async (caller, input) => {
        const query = pick(input, ["search", "archived", "offset"]);
        const page = await this.workspace.conversations(caller, {
          ...query,
          limit: NATIVE_HISTORY_PAGE,
        });
        const states = await this.states.ofMany(
          caller.user.id,
          page.items.map((row) => row.id),
        );
        return {
          items: page.items.map((row) => ({
            ...project(row, conversationFields),
            unread: states.get(row.id)?.unread ?? false,
            section: states.get(row.id)?.section ?? null,
            forkedFrom: states.get(row.id)?.forkedFrom?.id ?? null,
          })),
          hasMore: page.hasMore,
        };
      },
      "conversations-messages": async (caller, input) => {
        const { id, before } = pick(input, ["id", "before"]);
        let hasMore = false;
        const reply = {
          header: (_name: string, value: string) => {
            hasMore = value === "1";
          },
        };
        const rows = await this.chat.getChatHistory(
          identifier(id),
          caller,
          before === undefined ? undefined : String(identifier(before)),
          String(NATIVE_HISTORY_PAGE),
          reply as unknown as FastifyReply,
        );
        return {
          items: rows.map((row) => this.message(row)),
          hasMore,
          ...(before === undefined
            ? { state: await this.states.of(caller.user.id, identifier(id)) }
            : {}),
        };
      },
      "conversations-update": async (caller, input) => {
        const { id, ...patch } = pick(input, [
          "id",
          "title",
          "pinned",
          "archived",
          "projectId",
          "unread",
          "section",
        ]);
        const { unread, section, ...rest } = patch;
        const placed =
          unread === undefined && section === undefined
            ? await this.states.of(caller.user.id, identifier(id))
            : await this.states.place(caller.user.id, identifier(id), {
                unread,
                section,
              });
        return {
          ...project(
            await this.workspace.patchConversation(
              caller,
              identifier(id),
              rest,
            ),
            conversationFields,
          ),
          unread: placed.unread,
          section: placed.section,
        };
      },
      "conversations-mark": async (caller, input) => {
        const { id, messageId, ...marks } = pick(input, [
          "id",
          "messageId",
          "chapter",
          "rating",
        ]);
        return this.states.mark(
          caller.user.id,
          identifier(id),
          identifier(messageId),
          marks,
        );
      },
      "conversations-fork": async (caller, input) => {
        const { id, messageId, title } = pick(input, [
          "id",
          "messageId",
          "title",
        ]);
        const from = identifier(id);
        const through =
          messageId === undefined ? undefined : identifier(messageId);
        this.spend("fork", caller.user.id, 10);
        return project(
          await this.states.fork(caller.user.id, from, {
            title,
            messageId: through,
          }),
          conversationFields,
        );
      },
      "conversations-share": async (caller, input) => {
        const { id, action } = pick(input, ["id", "action"]);
        const chat = identifier(id);
        if (action === "status") return this.share(caller, chat, "status");
        if (action === "link") {
          const { publicId } = await this.workspace.conversationKey(
            caller,
            chat,
          );
          return { url: `${CANONICAL_NATIVE_ACCOUNT_ORIGIN}/c/${publicId}` };
        }
        if (action !== "create" && action !== "delete")
          throw new BadRequestException("invalid_request");
        this.spend("share", caller.user.id, 20);
        return this.share(caller, chat, action);
      },
      "remote-open": async (caller, input) => {
        const { id, title } = pick(input, ["id", "title"]);
        this.spend("remote-open", caller.user.id, 20);
        const { code, ...opened } = await this.remote.open(
          caller.user.id,
          id,
          title,
        );
        return {
          ...opened,
          url: `${CANONICAL_NATIVE_ACCOUNT_ORIGIN}/remote/${String(id)}#${code}`,
        };
      },
      "remote-sync": async (caller, input) => {
        const { id, view } = pick(input, ["id", "view"]);
        this.spend("remote-sync", caller.user.id, 240);
        return this.remote.sync(caller.user.id, id, view);
      },
      "remote-close": async (caller, input) =>
        this.remote.close(caller.user.id, pick(input, ["id"]).id),
      "conversations-compact": async (caller, input) => {
        const id = identifier(pick(input, ["id"]).id);
        this.spend("compact", caller.user.id, 6);
        return this.chats.compactConversation(caller.user.id, id);
      },
      "conversations-delete": async (caller, input) =>
        this.workspace.deleteConversation(
          caller,
          identifier(pick(input, ["id"]).id),
        ),
      "projects-list": async (caller, input) => {
        pick(input, []);
        const rows = await this.workspace.projects(caller);
        return { items: rows.map((row) => project(row, projectFields)) };
      },
      "projects-save": async (caller, input) => {
        const { id, ...body } = pick(input, [
          "id",
          "name",
          "instructions",
          "files",
          "removeFileIds",
          "libraryIds",
          "icon",
          "color",
          "pinned",
          "archived",
          "unread",
          "muted",
          "repository",
        ]);
        const saved =
          id === undefined
            ? await this.workspace.createProject(caller, body)
            : await this.workspace.updateProject(caller, identifier(id), body);
        return project(saved, projectFields);
      },
      "projects-delete": async (caller, input) =>
        this.workspace.deleteProject(
          caller,
          identifier(pick(input, ["id"]).id),
        ),
      "library-list": async (caller, input) => {
        const page = await this.workspace.library(
          caller,
          pick(input, ["search", "tab", "sort", "offset", "conversationId"]),
        );
        return {
          items: page.items.map((row) => ({
            ...project(row, libraryFields),
            url: this.webUrl(row.url),
            artifactId: artifactIdOf(row.url),
          })),
          hasMore: page.hasMore,
        };
      },
      "library-get": async (caller, input) => {
        const row = await this.workspace.libraryItem(
          caller,
          identifier(pick(input, ["id"]).id),
        );
        const content = row.content?.startsWith("data:") ? null : row.content;
        return {
          ...project(row, libraryFields),
          url: this.webUrl(row.url),
          artifactId: artifactIdOf(row.url),
          content: content ?? null,
        };
      },
      "library-create": async (caller, input) => {
        const row = await this.workspace.createLibrary(
          caller,
          pick(input, [
            "name",
            "type",
            "content",
            "data",
            "mime_type",
            "conversationId",
          ]),
        );
        return { ...project(row, libraryFields), url: this.webUrl(row.url) };
      },
      "artifacts-get": async (caller, input) =>
        this.artifacts.get(caller.user.id, pick(input, ["id"]).id),
      "artifacts-save": async (caller, input) =>
        this.artifacts.save(
          caller.user.id,
          pick(input, [
            "id",
            "kind",
            "title",
            "content",
            "revision",
            "conversationId",
          ]),
        ),
      "artifacts-versions": async (caller, input) =>
        this.artifacts.versions(caller.user.id, pick(input, ["id"]).id),
      "artifacts-version": async (caller, input) => {
        const { id, revision } = pick(input, ["id", "revision"]);
        return this.artifacts.version(caller.user.id, id, revision);
      },
      "artifacts-export": async (caller, input) => {
        const { id, format } = pick(input, ["id", "format"]);
        const file = await this.artifacts.export(caller.user.id, id, format);
        if (file.data.length > MAX_NATIVE_FILE)
          throw new PayloadTooLargeException("The file is too large");
        return { ...file, data: file.data.toString("base64") };
      },
      "artifacts-image": async (caller, input) =>
        this.artifacts.addImage(caller.user.id, pick(input, ["data"])),
      "artifacts-delete": async (caller, input) =>
        this.artifacts.remove(caller.user.id, pick(input, ["id"]).id),
      "pins-list": async (caller, input) => {
        pick(input, []);
        return this.workspace.pins(caller);
      },
      "pins-save": async (caller, input) =>
        this.workspace.updatePin(caller, pick(input, ["kind", "id", "pinned"])),
      "library-update": async (caller, input) => {
        const { id, ...body } = pick(input, ["id", "name", "isFavorite"]);
        const row = await this.workspace.updateLibrary(
          caller,
          identifier(id),
          body,
        );
        return {
          ...project(row, libraryFields),
          url: this.webUrl(row.url),
        };
      },
      "library-delete": async (caller, input) =>
        this.workspace.deleteLibrary(
          caller,
          identifier(pick(input, ["id"]).id),
        ),
      "scheduled-list": async (caller, input) => {
        pick(input, []);
        return this.workspace.scheduled(caller);
      },
      "scheduled-save": async (caller, input) => {
        const { id, ...body } = pick(input, ["id", ...taskInputFields]);
        return id === undefined
          ? this.workspace.createScheduled(caller, body)
          : this.workspace.updateScheduled(caller, identifier(id), body);
      },
      "scheduled-run": async (caller, input) =>
        this.workspace.runScheduled(caller, identifier(pick(input, ["id"]).id)),
      "scheduled-runs": async (caller, input) =>
        this.workspace.scheduledRuns(
          caller,
          identifier(pick(input, ["id"]).id),
        ),
      "trash-list": async (caller, input) => {
        pick(input, []);
        return this.workspace.listTrash(caller);
      },
      "trash-restore": async (caller, input) => {
        const { kind, id } = pick(input, ["kind", "id"]);
        if (kind !== "chat" && kind !== "project" && kind !== "library")
          throw new BadRequestException("invalid_request");
        const item = identifier(id);
        this.spend("trash-restore", caller.user.id, 60);
        return this.workspace.restoreTrash(caller, kind, item);
      },
      "scheduled-delete": async (caller, input) =>
        this.workspace.deleteScheduled(
          caller,
          identifier(pick(input, ["id"]).id),
        ),
      "plugins-list": async (caller, input) => {
        pick(input, []);
        return this.integrations.catalog(caller.user.id);
      },
      "plugins-enable": async (caller, input) => {
        await this.integrations.enable(caller.user.id, this.plugin(input));
        return { success: true };
      },
      "plugins-disconnect": async (caller, input) => {
        await this.integrations.disconnect(caller.user.id, this.plugin(input));
        return { success: true };
      },
      "plugins-token": async (caller, input) => {
        const { id, fields } = pick(input, ["id", "fields"]);
        await this.integrations.connectToken(
          caller.user.id,
          this.plugin({ id }),
          { fields: this.object(fields) },
        );
        return { success: true };
      },
      "plugins-settings": async (caller, input) => {
        const { id, policy } = pick(input, ["id", "policy"]);
        return this.integrations.updateSettings(
          caller.user.id,
          this.plugin({ id }),
          { policy },
        );
      },
      "connections-list": async (caller, input) => {
        pick(input, []);
        const { connections } = await this.workspace.plugins(caller);
        return {
          items: connections.map((row) => project(row, connectionFields)),
        };
      },
      "connections-save": async (caller, input) => {
        const { id, ...body } = pick(input, [
          "id",
          "name",
          "endpoint",
          "apiKey",
        ]);
        const saved =
          id === undefined
            ? await this.workspace.createConnection(caller, body)
            : await this.workspace.updateConnection(
                caller,
                identifier(id),
                body,
              );
        return project(saved, connectionFields);
      },
      "connections-delete": async (caller, input) =>
        this.workspace.deleteConnection(
          caller,
          identifier(pick(input, ["id"]).id),
        ),
      "skills-list": async (caller, input) => {
        pick(input, []);
        const { items } = await this.workspace.presets(caller);
        return { items: items.map((row) => project(row, skillFields)) };
      },
      "skills-save": async (caller, input) => {
        const { id, ...body } = pick(input, [
          "id",
          "name",
          "description",
          "instructions",
          "model",
        ]);
        const saved =
          id === undefined
            ? await this.workspace.createPreset(caller, body)
            : await this.workspace.updatePreset(caller, identifier(id), body);
        return project(saved, skillFields);
      },
      "skills-delete": async (caller, input) =>
        this.workspace.deletePreset(caller, identifier(pick(input, ["id"]).id)),
      "skills-installed": async (caller, input) => {
        pick(input, []);
        return this.skills.installed(caller);
      },
      "skills-catalog": async (caller, input) =>
        this.skills.catalog(caller, await validated(SkillCatalogDto, input)),
      "skills-detail": async (caller, input) =>
        this.skills.detail(caller, await validated(SkillDetailDto, input)),
      "skills-install": async (caller, input) =>
        this.skills.install(caller, await validated(InstallSkillDto, input)),
      "skills-enable": async (caller, input) =>
        this.skills.enable(caller, await validated(EnableSkillDto, input)),
      "skills-remove": async (caller, input) =>
        this.skills.remove(caller, await validated(RemoveSkillDto, input)),
      "preferences-get": async (caller, input) => {
        pick(input, []);
        return project(
          await this.workspace.preferences(caller),
          preferenceFields,
        );
      },
      "preferences-save": async (caller, input) =>
        project(
          await this.workspace.updatePreferences(
            caller,
            pick(input, preferenceFields),
          ),
          preferenceFields,
        ),
      "memory-list": async (caller, input) => {
        pick(input, []);
        const { items } = await this.workspace.memory(caller);
        return { items: items.map((row) => project(row, memoryFields)) };
      },
      "memory-save": async (caller, input) => {
        const { id, ...body } = pick(input, [
          "id",
          "content",
          "enabled",
          "projectId",
        ]);
        const saved =
          id === undefined
            ? await this.workspace.createMemory(caller, body)
            : await this.workspace.updateMemory(caller, identifier(id), body);
        return project(saved, memoryFields);
      },
      "memory-delete": async (caller, input) =>
        this.workspace.deleteMemory(caller, identifier(pick(input, ["id"]).id)),
      "handoff-get": async (caller, input) => {
        pick(input, []);
        this.spend("handoff", caller.user.id, 60);
        return this.handoff.get(caller.user.id);
      },
      "handoff-open": async (caller, input) => {
        const body = await validated(OpenChatDto, input);
        this.spend("handoff-open", caller.user.id, 60);
        return this.handoff.open(caller.user.id, body);
      },
      "handoff-save": async (caller, input) => {
        const body = await validated(SaveDraftDto, input);
        this.spend("handoff-save", caller.user.id, 60);
        return this.handoff.save(caller.user.id, body);
      },
      "handoff-files": async (caller, input) => {
        const { place } = await validated(DraftPlaceDto, input);
        this.spend("handoff-files", caller.user.id, 30);
        return this.handoff.files(caller.user.id, place);
      },
      "handoff-clear": async (caller, input) => {
        pick(input, []);
        return this.handoff.clear(caller.user.id);
      },
      "text-help": async (caller, input) => {
        const body = await validated(TextHelpDto, input);
        this.spend("text-help", caller.user.id, 20);
        return this.texts.help(caller.user.id, body);
      },
      "meeting-part": async (caller, input) => {
        const body = await validated(MeetingPartDto, input);
        this.spend("meeting-part", caller.user.id, 20);
        return this.meetings.part(caller.user.id, body);
      },
      "meeting-summary": async (caller, input) => {
        const body = await validated(MeetingSummaryDto, input);
        this.spend("meeting-summary", caller.user.id, 6);
        await this.limits?.spend(caller.user.id, MEETING_LIMIT);
        return this.meetings.summary(caller.user.id, body);
      },
      "voice-transcribe": async (caller, input) => {
        const body = await validated(TranscribeVoiceDto, input);
        this.spend("transcribe", caller.user.id, 40);
        return this.voice.transcribe(body, caller);
      },
      "voice-speak": async (caller, input) => {
        const body = await validated(SpeakVoiceDto, input);
        this.spend("speak", caller.user.id, 120);
        return this.voice.speak(body);
      },
      "chat-stop": async (caller, input) => {
        const { clientRequestId } = pick(input, ["clientRequestId"]);
        if (
          typeof clientRequestId !== "string" ||
          !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(clientRequestId)
        )
          throw new BadRequestException("invalid_request");
        return this.workspace.stop(caller, { clientRequestId });
      },
      "interactions-get": async (caller, input) => {
        pick(input, []);
        return project(
          await this.users.interactionSettings(caller.user.id),
          interactionFields,
        );
      },
      "interactions-save": async (caller, input) => {
        const body = await validated(
          InteractionSettingsDto,
          pick(input, interactionFields),
        );
        this.spend("interactions", caller.user.id, 60);
        return project(
          await this.profile.updateInteractionSettings(caller.user.id, {
            ...body,
          }),
          interactionFields,
        );
      },
      "notifications-list": async (caller, input) => {
        pick(input, []);
        const rows = await this.notifications.getUserNotifications(
          caller.user.id,
        );
        return {
          items: rows.map((row) =>
            project(row, ["id", "title", "message", "isRead", "createdAt"]),
          ),
        };
      },
      "account-overview": async (caller, input) => {
        pick(input, []);
        const [user, security] = await Promise.all([
          this.users.findOneById(caller.user.id),
          this.profile.security(caller.user.id),
        ]);
        if (!user) throw new NotFoundException("account_not_found");
        return {
          credits: Number(user.credits),
          hasAvatar: Boolean(user.avatar),
          ...security,
        };
      },
      "account-avatar": async (caller, input) => {
        pick(input, []);
        const image = await this.users.avatarPicture(caller.user.id);
        return image
          ? { mimeType: image.type, data: image.body.toString("base64") }
          : { mimeType: null, data: null };
      },
      "name-save": async (caller, input) => {
        const { name } = await validated(
          UpdateProfileDto,
          pick(input, ["name"]),
        );
        if (!name || name.trim().length < 2)
          throw new BadRequestException("invalid_request");
        this.spend("name", caller.user.id, 10);
        await this.users.updateUser(caller.user.id, { name: name.trim() });
        return { success: true };
      },
      "avatar-save": async (caller, input) => {
        const { avatar } = await validated(
          UpdateProfileDto,
          pick(input, ["avatar"]),
        );
        if (avatar === undefined || avatar.startsWith("https://"))
          throw new BadRequestException("invalid_request");
        this.spend("avatar", caller.user.id, 10);
        await this.users.updateUser(caller.user.id, { avatar });
        return { success: true };
      },
      "account-sessions": async (caller, input) => {
        pick(input, []);
        const rows = await this.data.devices(caller.user.id);
        return {
          items: rows.map((row) =>
            project(row, [
              "id",
              "name",
              "userAgent",
              "ip",
              "createdAt",
              "lastUsedAt",
            ]),
          ),
        };
      },
      "session-revoke": async (caller, input) => {
        const { id } = pick(input, ["id"]);
        if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id))
          throw new BadRequestException("invalid_id");
        for (const session of await this.users.revokeDevice(caller.user.id, id))
          this.profile.disconnectSession(session);
        return { success: true };
      },
      "sessions-revoke": async (caller, input) => {
        pick(input, []);
        await this.profile.revokeSessions(caller.user.id);
        return { success: true };
      },
      "account-history": async (caller, input) => {
        const { cursor } = pick(input, ["cursor"]);
        if (
          cursor !== undefined &&
          (typeof cursor !== "string" || cursor.length > 512)
        )
          throw new BadRequestException("invalid_request");
        const { items, nextCursor } = await this.users.securityHistory(
          caller.user.id,
          cursor,
        );
        return { items, nextCursor };
      },
      "account-transactions": async (caller, input) => {
        const query = await validated(
          TransactionsQueryDto,
          pick(input, ["page", "type"]),
        );
        const { items, meta } = await this.users.getUserTransactions(
          caller.user.id,
          { page: query.page, limit: 20 },
          query.type,
        );
        return {
          items: items.map((row) =>
            project(row, [
              "id",
              "amount",
              "creditsAmount",
              "status",
              "type",
              "description",
              "createdAt",
            ]),
          ),
          hasMore: meta.currentPage < meta.totalPages,
        };
      },
      "account-purchases": async (caller, input) => {
        pick(input, []);
        const { items } = await this.billing.purchases(caller.user.id);
        return { items: items.map((row) => project(row, purchaseFields)) };
      },
      "account-receipt": async (caller, input) => {
        const id = identifier(pick(input, ["id"]).id);
        this.spend("receipt", caller.user.id, 20);
        const { invoice, pdf } = await this.invoices.pdfFor(caller.user.id, id);
        return {
          number: invoice.number,
          data: Buffer.from(pdf).toString("base64"),
        };
      },
      "session-rename": async (caller, input) => {
        const { id, name } = pick(input, ["id", "name"]);
        return this.data.renameDevice(caller.user.id, id, name);
      },
      "account-shares": async (caller, input) => {
        pick(input, []);
        const { items } = await this.data.shared(caller.user.id);
        return {
          items: items.map(({ path, ...row }) => ({
            ...row,
            url: `${CANONICAL_NATIVE_ACCOUNT_ORIGIN}${path}`,
          })),
        };
      },
      "account-files": async (caller, input) => {
        pick(input, []);
        this.spend("files", caller.user.id, 30);
        return this.data.files(caller.user.id);
      },
      "account-ratings": async (caller, input) => {
        pick(input, []);
        return this.data.ratings(caller.user.id);
      },
      "account-usage": async (caller, input) => {
        const query = await validated(
          UsageReportDto,
          pick(input, ["from", "to", "model"]),
        );
        this.spend("usage", caller.user.id, 60);
        return this.data.usage(caller.user.id, query);
      },
      "account-export": async (caller, input) => {
        const query = await validated(
          ExportDto,
          pick(input, ["part", "after", "from", "to"]),
        );
        this.spend("export", caller.user.id, 600);
        await this.deletion.owner.require(caller.user.id, "app");
        if (!query.after) await this.deletion.tellAboutExport(caller.user.id);
        return this.data.export(caller.user.id, query);
      },
      "plugin-action": async (caller, input) => {
        const { id, action } = pick(input, ["id", "action"]);
        if (typeof id !== "string" || !isUUID(id))
          throw new BadRequestException("invalid_request");
        const userId = caller.user.id;
        if (action === "status") return this.plugins.get(userId, id);
        if (action === "cancel") return this.plugins.cancel(userId, id);
        if (action !== "confirm")
          throw new BadRequestException("invalid_request");
        this.spend("plugin-action", userId, 30);
        return this.plugins.confirm(userId, id);
      },
      "media-link": async (caller, input) => {
        const { id } = pick(input, ["id"]);
        if (typeof id !== "string" || !isUUID(id))
          throw new BadRequestException("invalid_request");
        return { path: mediaLink(id, caller.user.id) };
      },
      "account-proof": async (caller, input) => {
        const { code } = await validated(OwnerProofDto, pick(input, ["code"]));
        this.spend("proof", caller.user.id, 20);
        return code
          ? this.deletion.owner.confirm(caller.user.id, "app", code)
          : this.deletion.owner.ask(caller.user.id, "app");
      },
      "account-deletion": async (caller, input) => {
        const { action, email } = pick(input, ["action", "email"]);
        const userId = caller.user.id;
        if (action === "status") return this.deletion.status(userId);
        if (action === "cancel") return this.deletion.cancel(userId);
        if (action !== "request")
          throw new BadRequestException("invalid_request");
        this.spend("deletion", userId, 5);
        await this.deletion.owner.require(userId, "app");
        return this.deletion.request(userId, email);
      },
      "account-referrals": async (caller, input) => {
        pick(input, []);
        return this.users.getAffiliateStats(caller.user.id);
      },
    };
  }

  private async share(
    caller: Caller,
    id: number,
    action: "status" | "create" | "delete",
  ) {
    const userId = caller.user.id;
    if (action === "delete") {
      await this.shares.unshare(userId, id);
      return { shared: false };
    }
    const state =
      action === "create"
        ? await this.shares.share(userId, id)
        : await this.shares.status(userId, id);
    return state.shared
      ? {
          shared: true,
          url: `${CANONICAL_NATIVE_ACCOUNT_ORIGIN}${state.path}`,
          sharedAt: state.sharedAt,
          upToDate: state.upToDate,
        }
      : { shared: false };
  }

  private spend(kind: string, accountId: number, limit: number) {
    const now = Date.now();
    if (this.spent.size > 5_000)
      for (const [key, { until }] of this.spent)
        if (until <= now) this.spent.delete(key);
    const key = `${kind}:${accountId}`;
    const known = this.spent.get(key);
    const window =
      known && known.until > now ? known : { until: now + 60_000, count: 0 };
    if (window.count >= limit)
      throw new HttpException("rate_limited", HttpStatus.TOO_MANY_REQUESTS);
    window.count += 1;
    this.spent.set(key, window);
  }

  async run(
    accountId: number,
    operation: NativeWorkspaceOperation,
    input: unknown,
  ): Promise<unknown> {
    const handler = this.handlers[operation];
    if (!handler) throw new NotFoundException("native_workspace_not_found");
    await this.limits?.spend(accountId, { name: "native", minute: 300 });
    if (AI_OPERATIONS.has(operation))
      await this.limits?.spend(accountId, AI_HELP_LIMIT);
    else if (/(?:save|create|image|import|start)$/.test(operation))
      await this.limits?.spend(accountId, {
        name: "native-write",
        minute: 120,
        day: 5_000,
      });
    return handler(this.caller(accountId), this.object(input));
  }

  async stream(accountId: number, input: unknown, reply: FastifyReply) {
    const body = pick(this.object(input), [
      "message",
      "model",
      "clientRequestId",
      "conversationId",
      "projectId",
      "presetId",
      "files",
      "mode",
      "routePreference",
      "artifactId",
      "artifactKind",
    ]);
    if (
      typeof body.clientRequestId !== "string" ||
      typeof body.model !== "string"
    )
      throw new BadRequestException("invalid_request");
    await this.limits?.spend(accountId, AI_LIMIT);
    await this.chat.streamMessage(
      await validated(StreamMessageDto, body),
      this.caller(accountId),
      reply,
    );
  }

  private plugin(input: Input) {
    const { id } = pick(input, ["id"]);
    if (typeof id !== "string" || !/^[a-z\d-]{1,64}$/.test(id))
      throw new BadRequestException("invalid_id");
    return id;
  }

  private models() {
    const { models } = nativeModelCatalog(this.pricing);
    return {
      auto: AUTO_MODEL,
      items: models.map(({ id, label, creditCost }) => ({
        id,
        label,
        creditCost,
        contextTokens: contextBudget(id, creditCost),
      })),
    };
  }

  private message(row: object) {
    const base = project(row, messageFields);
    const { files, meta } = row as { files?: unknown; meta?: MessageMeta };
    return {
      ...base,
      ...(meta?.context ? { context: meta.context } : {}),
      files: Array.isArray(files)
        ? files.map((file: Input) => ({
            name: typeof file.name === "string" ? file.name : "",
            mimeType: typeof file.mime_type === "string" ? file.mime_type : "",
          }))
        : [],
    };
  }

  private webUrl(url: string | null) {
    if (!url) return null;
    if (url.startsWith(MEDIA_PATH))
      return CANONICAL_NATIVE_ACCOUNT_ORIGIN + url;
    return url.startsWith("https://") ? url : null;
  }

  private caller(accountId: number): Caller {
    return { user: { id: accountId }, headers: {} };
  }

  private object(input: unknown): Input {
    if (input === undefined || input === null) return {};
    if (typeof input !== "object" || Array.isArray(input))
      throw new BadRequestException("invalid_request");
    return input as Input;
  }
}
