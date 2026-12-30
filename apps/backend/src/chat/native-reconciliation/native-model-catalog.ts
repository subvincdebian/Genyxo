import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { StreamMessageDto } from "../dto/stream-message.dto";
import {
  ModelType,
  RESERVE_ONLY,
  type PricingService,
} from "../pricing.service";
import { labelOf } from "../routing/model-router";

const MAX_CATALOG_ITEMS = 128;
const MAX_MODEL_STRING = 120;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/u;
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/u;

export interface NativeModelChoice {
  readonly id: string;
  readonly label: string;
  readonly creditCost: number;
  readonly reasoningLevels: readonly string[];
}
export interface NativeModelCatalog {
  readonly version: 1;
  readonly models: readonly NativeModelChoice[];
  readonly capabilities: { readonly stream: false; readonly stop: false };
}

function textChoice(
  id: string,
  cost: number,
  type: ModelType,
): NativeModelChoice | null {
  const label = labelOf(id);
  // Named text entries only. MODELS_CONFIG also contains media and
  // text-typed specialist endpoints that aren't conversational model picks.
  if (
    type !== ModelType.TEXT ||
    label === id ||
    !MODEL_ID.test(id) ||
    id.trim() !== id ||
    id.length > MAX_MODEL_STRING ||
    typeof label !== "string" ||
    !label ||
    label.length > MAX_MODEL_STRING ||
    /[\p{Cc}\p{Cf}]/u.test(label) ||
    !Number.isSafeInteger(cost) ||
    cost < 0
  )
    return null;
  return { id, label, creditCost: cost, reasoningLevels: [] };
}

/** Read-only projection of Account pricing and routing labels, not a live availability check. */
export function nativeModelCatalog(
  pricing: Pick<PricingService, "listModels">,
): NativeModelCatalog {
  const models = pricing
    .listModels()
    .filter(({ id }) => !RESERVE_ONLY.has(id))
    .map(({ id, cost, type }) => textChoice(id, cost, type))
    .filter((model): model is NativeModelChoice => model !== null)
    .sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id)));
  if (
    models.length > MAX_CATALOG_ITEMS ||
    new Set(models.map((m) => m.id)).size !== models.length
  )
    throw new Error("Invalid native model catalogue");
  return { version: 1, models, capabilities: { stream: false, stop: false } };
}

export class NativeTextProposalError extends Error {
  readonly code: "invalid_request" | "unsupported_model";
  constructor(code: NativeTextProposalError["code"]) {
    super(code);
    this.code = code;
  }
}

export interface NativeTextProposal {
  readonly message: string;
  readonly model: string;
  readonly clientRequestId: string;
  readonly conversationId?: number;
}

/**
 * Validation seam for an eventual authenticated Account turn; not an HTTP route.
 * No permission decision, reservation, continuation or provider call is performed here.
 */
export function validateNativeTextProposal(
  body: unknown,
  pricing: Pick<PricingService, "getModelConfig">,
): NativeTextProposal {
  const invalid = () => new NativeTextProposalError("invalid_request");
  if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid();
  const input = body as Record<string, unknown>;
  const { message, model, clientRequestId, conversationId } = input;
  const required = ["message", "model", "clientRequestId"];
  if (
    !required.every((name) => Object.hasOwn(input, name)) ||
    !Object.keys(input).every(
      (name) => required.includes(name) || name === "conversationId",
    ) ||
    typeof message !== "string" ||
    !message.trim() ||
    Buffer.byteLength(message, "utf8") > 8192 ||
    /\p{Surrogate}/u.test(message) ||
    typeof model !== "string" ||
    model.length > MAX_MODEL_STRING ||
    model.trim() !== model ||
    !MODEL_ID.test(model) ||
    typeof clientRequestId !== "string" ||
    clientRequestId.trim() !== clientRequestId ||
    !REQUEST_ID.test(clientRequestId) ||
    (Object.hasOwn(input, "conversationId") &&
      (typeof conversationId !== "number" ||
        !Number.isSafeInteger(conversationId) ||
        conversationId < 1))
  )
    throw invalid();
  const config = pricing.getModelConfig(model);
  if (!config || !textChoice(model, config.cost, config.type))
    throw new NativeTextProposalError("unsupported_model");

  // Reuse the existing Account DTO's text sanitization and maximum message length.
  // Coercion has already been disallowed by the exact field checks above.
  const dto = plainToInstance(StreamMessageDto, {
    message,
    model,
    clientRequestId,
    ...(conversationId === undefined ? {} : { conversationId }),
  });
  if (
    validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }).length ||
    !dto.message?.trim()
  )
    throw invalid();
  return Object.freeze({
    message: dto.message,
    model,
    clientRequestId,
    ...(dto.conversationId === undefined
      ? {}
      : { conversationId: dto.conversationId }),
  });
}
