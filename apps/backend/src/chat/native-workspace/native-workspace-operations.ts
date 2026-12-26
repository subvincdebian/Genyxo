import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { plainToInstance, type ClassConstructor } from "class-transformer";
import { validate } from "class-validator";
import type { FastifyReply } from "fastify";
import { IntegrationsService } from "../../integrations/integrations.service";
import { ChatController } from "../chat.controller";
import { StreamMessageDto } from "../dto/stream-message.dto";
import { nativeModelCatalog } from "../native-reconciliation/native-model-catalog";
import { PricingService } from "../pricing.service";
import { AUTO_MODEL } from "../routing/model-router";
import { VoiceController } from "../voice/voice.controller";
import { SpeakVoiceDto, TranscribeVoiceDto } from "../voice/voice.dto";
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
import type { NativeWorkspaceOperation } from "./native-workspace-routes";

type Input = Record<string, unknown>;
type Caller = { user: { id: number }; headers: Record<string, never> };
type Handler = (caller: Caller, input: Input) => Promise<unknown>;

const MEDIA_PATH = "/api/chat/media/";
export const NATIVE_HISTORY_PAGE = 50;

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
  "createdAt",
] as const;
const memoryFields = ["id", "content", "enabled", "updatedAt"] as const;
const preferenceFields = [
  "timezone",
  "memory",
  "customInstructions",
  "responseLanguage",
  "sidebar",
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
  ) {
    this.handlers = {
      "models-list": async () => this.models(),
      "conversations-list": async (caller, input) => {
        const query = pick(input, ["search", "archived", "offset"]);
        const page = await this.workspace.conversations(caller, {
          ...query,
          limit: NATIVE_HISTORY_PAGE,
        });
        return {
          items: page.items.map((row) => project(row, conversationFields)),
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
        };
      },
      "conversations-update": async (caller, input) => {
        const { id, ...patch } = pick(input, [
          "id",
          "title",
          "pinned",
          "archived",
          "projectId",
        ]);
        return project(
          await this.workspace.patchConversation(caller, identifier(id), patch),
          conversationFields,
        );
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
          pick(input, ["search", "tab", "sort", "offset"]),
        );
        return {
          items: page.items.map((row) => ({
            ...project(row, libraryFields),
            url: this.webUrl(row.url),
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
          content: content ?? null,
        };
      },
      "library-create": async (caller, input) => {
        const row = await this.workspace.createLibrary(
          caller,
          pick(input, ["name", "type", "content", "data", "mime_type"]),
        );
        return { ...project(row, libraryFields), url: this.webUrl(row.url) };
      },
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
        const { id, ...body } = pick(input, ["id", "content", "enabled"]);
        const saved =
          id === undefined
            ? await this.workspace.createMemory(caller, body)
            : await this.workspace.updateMemory(caller, identifier(id), body);
        return project(saved, memoryFields);
      },
      "memory-delete": async (caller, input) =>
        this.workspace.deleteMemory(caller, identifier(pick(input, ["id"]).id)),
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
    };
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
    ]);
    if (
      typeof body.clientRequestId !== "string" ||
      typeof body.model !== "string"
    )
      throw new BadRequestException("invalid_request");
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
      })),
    };
  }

  private message(row: object) {
    const base = project(row, messageFields);
    const files = (row as { files?: unknown }).files;
    return {
      ...base,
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
