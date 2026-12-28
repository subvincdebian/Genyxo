import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { TokenCipher } from "../../integrations/token-cipher";
import { WorkspaceRecord } from "../workspace/workspace-record.entity";
import { OwnKeyFailure, ownKeyFailure } from "./own-key-failure";
import { createOwnModel, type OwnModel } from "./own-model";
import {
  isCustomProvider,
  OWN_PROVIDERS,
  parseOwnModel,
  readOwnModels,
  typedModels,
  type CustomProvider,
  type OwnModelInfo,
  type OwnProvider,
} from "./own-models";
import { serviceAddress, serviceFetch, serviceName } from "./own-service";

const KEY = "own-key";
const MODELS = "own-models";
const UNIQUE = ["userId", "kind", "recordKey"];
const DAY = 86_400_000;
const CHECK_TIMEOUT = 15_000;
const REFRESH_TIMEOUT = 5_000;
const PROBE_TIMEOUT = 25_000;
const PROVIDER_KEY = /^[\x21-\x7e]{20,400}$/;
const CUSTOM_KEY = /^[\x21-\x7e]{8,400}$/;
const MAX_CATALOG = 8 * 1024 * 1024;

export interface OwnKeys {
  readonly items: readonly {
    readonly provider: OwnProvider;
    readonly hint: string;
    readonly addedAt: string;
    readonly name?: string;
    readonly address?: string;
  }[];
  readonly models: readonly OwnModelInfo[];
}

export interface OwnServiceInput {
  readonly address?: string;
  readonly models?: readonly string[];
}

@Injectable()
export class OwnKeysService {
  private readonly logger = new Logger(OwnKeysService.name);
  private readonly cipher: TokenCipher;

  constructor(
    config: ConfigService,
    @InjectRepository(WorkspaceRecord)
    private readonly records: Repository<WorkspaceRecord>,
  ) {
    this.cipher = new TokenCipher(
      config.get<string>("INTEGRATIONS_ENCRYPTION_KEY") ||
        config.get<string>("WORKSPACE_ENCRYPTION_KEY"),
    );
  }

  async list(userId: number): Promise<OwnKeys> {
    const [keys, catalogs] = await Promise.all([
      this.records.find({ where: { userId, kind: KEY } }),
      this.records.find({ where: { userId, kind: MODELS } }),
    ]);
    const known = new Map(keys.map((row) => [row.recordKey, row]));
    const rows = OWN_PROVIDERS.flatMap((provider) => {
      const row = known.get(provider);
      return row ? [{ provider, row }] : [];
    });
    const models = await Promise.all(
      rows.map(({ provider, row }) =>
        this.freshModels(
          userId,
          provider,
          row,
          catalogs.find((item) => item.recordKey === provider),
        ),
      ),
    );
    return {
      items: rows.map(({ provider, row }) => ({
        provider,
        hint: String(row.data.hint ?? ""),
        addedAt: String(row.data.addedAt ?? ""),
        ...(isCustomProvider(provider)
          ? {
              name: serviceName(this.addressOf(row)),
              address: this.addressOf(row),
            }
          : {}),
      })),
      models: models.flat(),
    };
  }

  async save(
    userId: number,
    provider: OwnProvider,
    value: string,
    service: OwnServiceInput = {},
  ): Promise<OwnKeys> {
    if (!this.cipher.available)
      throw new ServiceUnavailableException(
        "This server cannot store API keys yet",
      );
    const key = value.trim();
    const custom = isCustomProvider(provider);
    if (!(custom ? CUSTOM_KEY : PROVIDER_KEY).test(key))
      throw new BadRequestException("This does not look like an API key");
    const address = custom ? serviceAddress(service.address ?? "") : "";
    const typed = custom ? typedModels(provider, service.models ?? []) : [];
    if (custom && typed.length) await this.probe(typed[0], key, address);
    const models = typed.length
      ? typed
      : await this.fetchModels(provider, key, CHECK_TIMEOUT, address);
    if (!models.length)
      throw new OwnKeyFailure(custom ? "own_key_list" : "own_key_model");
    await this.storeModels(userId, provider, models, typed.length > 0);
    const data: WorkspaceRecord["data"] = {
      sealed: this.cipher.encrypt(this.bound(userId, provider, address) + key),
      hint: key.slice(-4),
      addedAt: new Date().toISOString(),
      ...(custom ? { address } : {}),
    };
    await this.records.upsert(
      { userId, kind: KEY, recordKey: provider, data },
      UNIQUE,
    );
    return this.list(userId);
  }

  async refresh(userId: number, provider: OwnProvider): Promise<OwnKeys> {
    const row = await this.keyRow(userId, provider);
    if (!row) throw new NotFoundException("API key not found");
    const catalog = await this.catalogRow(userId, provider);
    if (catalog?.data.typed) return this.list(userId);
    const models = await this.fetchModels(
      provider,
      this.unseal(userId, provider, row),
      CHECK_TIMEOUT,
      this.addressOf(row),
    );
    if (!models.length)
      throw new OwnKeyFailure(
        isCustomProvider(provider) ? "own_key_list" : "own_key_model",
      );
    await this.storeModels(userId, provider, models);
    return this.list(userId);
  }

  async remove(userId: number, provider: OwnProvider): Promise<OwnKeys> {
    await this.records.delete({ userId, kind: KEY, recordKey: provider });
    await this.records.delete({ userId, kind: MODELS, recordKey: provider });
    return this.list(userId);
  }

  async open(userId: number, model: string): Promise<OwnModel> {
    const target = parseOwnModel(model);
    const row = target ? await this.keyRow(userId, target.provider) : null;
    if (!target || !row) throw new OwnKeyFailure("own_key_missing");
    const catalog = await this.catalogRow(userId, target.provider);
    const info = this.modelsOf(catalog).find((item) => item.id === model);
    if (!info) throw new OwnKeyFailure("own_key_model");
    return createOwnModel(
      info,
      target.id,
      this.unseal(userId, target.provider, row),
      this.addressOf(row),
    );
  }

  private async probe(info: OwnModelInfo, key: string, address: string) {
    const target = parseOwnModel(info.id);
    if (!target) throw new OwnKeyFailure("own_key_model");
    const model = createOwnModel(info, target.id, key, address);
    try {
      const chunks = await model.open(
        { messages: [{ role: "user", content: "Hi" }], maxTokens: 16 },
        AbortSignal.timeout(PROBE_TIMEOUT),
      );
      for await (const chunk of chunks) if (chunk.choices) return;
    } catch (error) {
      throw ownKeyFailure(error);
    }
    throw new OwnKeyFailure("own_key_model");
  }

  private addressOf(row: WorkspaceRecord) {
    return String(row.data.address ?? "");
  }

  private catalogRow(userId: number, provider: OwnProvider) {
    return this.records.findOne({
      where: { userId, kind: MODELS, recordKey: provider },
    });
  }

  private keyRow(userId: number, provider: OwnProvider) {
    return this.records.findOne({
      where: { userId, kind: KEY, recordKey: provider },
    });
  }

  private bound(userId: number, provider: OwnProvider, address: string) {
    return `${userId}:${provider}:${address && `${address} `}`;
  }

  private unseal(userId: number, provider: OwnProvider, row: WorkspaceRecord) {
    const prefix = this.bound(userId, provider, this.addressOf(row));
    let plain = "";
    try {
      plain = this.cipher.decrypt(String(row.data.sealed ?? ""));
    } catch {
      this.logger.warn(`A stored ${provider} key could not be opened`);
    }
    if (!plain.startsWith(prefix)) throw new OwnKeyFailure("own_key_missing");
    return plain.slice(prefix.length);
  }

  private modelsOf(row: WorkspaceRecord | null | undefined): OwnModelInfo[] {
    return Array.isArray(row?.data.models)
      ? (row.data.models as OwnModelInfo[])
      : [];
  }

  private async freshModels(
    userId: number,
    provider: OwnProvider,
    key: WorkspaceRecord,
    catalog: WorkspaceRecord | undefined,
  ) {
    const known = this.modelsOf(catalog);
    if (catalog?.data.typed || Date.now() - Number(catalog?.data.at ?? 0) < DAY)
      return known;
    let models = known;
    try {
      const found = await this.fetchModels(
        provider,
        this.unseal(userId, provider, key),
        REFRESH_TIMEOUT,
        this.addressOf(key),
      );
      if (found.length) models = found;
    } catch {
      this.logger.warn(`The ${provider} model list was not refreshed`);
    }
    await this.storeModels(userId, provider, models);
    return models;
  }

  private async storeModels(
    userId: number,
    provider: OwnProvider,
    models: OwnModelInfo[],
    typed = false,
  ) {
    const data: WorkspaceRecord["data"] = { at: Date.now(), models, typed };
    await this.records.upsert(
      { userId, kind: MODELS, recordKey: provider, data },
      UNIQUE,
    );
  }

  private async fetchModels(
    provider: OwnProvider,
    key: string,
    timeout: number,
    address = "",
  ): Promise<OwnModelInfo[]> {
    const signal = AbortSignal.timeout(timeout);
    const bearer = { Authorization: `Bearer ${key}` };
    if (isCustomProvider(provider))
      return this.serviceModels(provider, address, bearer, signal);
    try {
      if (provider === "openrouter") {
        await this.request("https://openrouter.ai/api/v1/key", bearer, signal);
        return readOwnModels(
          provider,
          await this.request(
            "https://openrouter.ai/api/v1/models",
            bearer,
            signal,
          ),
        );
      }
      const [url, headers] = {
        openai: ["https://api.openai.com/v1/models", bearer],
        anthropic: [
          "https://api.anthropic.com/v1/models?limit=1000",
          { "x-api-key": key, "anthropic-version": "2023-06-01" },
        ],
        google: [
          "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
          { "x-goog-api-key": key },
        ],
      }[provider] as [string, Record<string, string>];
      return readOwnModels(provider, await this.request(url, headers, signal));
    } catch (error) {
      throw ownKeyFailure(error);
    }
  }

  private async serviceModels(
    provider: CustomProvider,
    address: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ) {
    try {
      return readOwnModels(
        provider,
        await this.request(`${address}/models`, headers, signal, serviceFetch),
      );
    } catch (error) {
      const { status } = error as { status?: unknown };
      if (error instanceof SyntaxError || status === 404 || status === 405)
        throw new OwnKeyFailure("own_key_list");
      throw ownKeyFailure(error);
    }
  }

  private async request(
    url: string,
    headers: Record<string, string>,
    signal: AbortSignal,
    send: typeof fetch = fetch,
  ): Promise<unknown> {
    const response = await send(url, { headers, signal, redirect: "error" });
    const body = await response.text();
    if (!response.ok)
      throw Object.assign(new Error(body.slice(0, 2000)), {
        status: response.status,
      });
    if (body.length > MAX_CATALOG) throw new Error("Model list is too large");
    return JSON.parse(body) as unknown;
  }
}
