import type { PricingService } from "../pricing.service";
import { validateNativeTextProposal } from "./native-model-catalog";
import type { NativeConversationPrincipal } from "./native-recent-conversations";
import { isUnprojectedPersonalScope } from "./request-status";

const CONTROL = "strict-zero-credit-new-text-v1";
const MAX_PROOF_LIFETIME_MS = 5000;

type NewTextProposal = Readonly<{
  message: string;
  model: string;
  clientRequestId: string;
}>;
export type NativeTextIntent = NewTextProposal & { readonly maxCreditCost: 0 };
export interface NativeTextAdmissionProof {
  readonly accountId: number;
  readonly sessionId: string;
  readonly scope: unknown;
  readonly model: string;
  readonly clientRequestId: string;
  readonly message: string;
  readonly expiresAt: number;
  /** Not a feature flag: authoritative proof that the eventual canonical lane
   * pins this text/model with no tools, memory, fallback or cost expansion. */
  readonly controls: typeof CONTROL;
}
export interface NativeTextAuthority {
  prove(
    principal: NativeConversationPrincipal,
    intent: NativeTextIntent,
  ): Promise<NativeTextAdmissionProof | null>;
}

type Decision =
  | {
      readonly state: "denied";
      readonly reason: "invalid" | "policy" | "price";
    }
  | {
      readonly state: "prepared";
      readonly principal: NativeConversationPrincipal;
      readonly intent: NativeTextIntent;
      readonly proofExpiresAt: number;
      readonly controls: typeof CONTROL;
    };

const invalid = (): Decision => ({ state: "denied", reason: "invalid" });
const policy = (): Decision => ({ state: "denied", reason: "policy" });
const price = (): Decision => ({ state: "denied", reason: "price" });

/**
 * Server-only admission prior to the shared Account claim/charge boundary.
 * No HTTP, durable claim, debit, provider, or dispatch. A prepared intent MUST
 * be rechecked and consumed by a restricted Account runtime; the ordinary web
 * ChatService text path is not that runtime (it enables tools/fallback).
 */
export class NativeTextAdmission {
  constructor(
    private readonly pricing: Pick<PricingService, "getModelConfig">,
    private readonly authority: NativeTextAuthority,
    private readonly now: () => number = Date.now,
  ) {}

  async prepare(
    principal: NativeConversationPrincipal,
    body: unknown,
  ): Promise<Decision> {
    if (
      !Number.isSafeInteger(principal?.accountId) ||
      principal.accountId <= 0 ||
      typeof principal.sessionId !== "string" ||
      !principal.sessionId ||
      principal.sessionId.length > 256 ||
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    )
      return invalid();
    const actor = Object.freeze({
      accountId: principal.accountId,
      sessionId: principal.sessionId,
    });
    const data = body as Record<string, unknown>;
    const keys = ["message", "model", "clientRequestId", "maxCreditCost"];
    if (
      Object.keys(data).length !== keys.length ||
      !keys.every((key) => Object.hasOwn(data, key)) ||
      data.maxCreditCost !== 0 ||
      Object.is(data.maxCreditCost, -0)
    )
      return invalid();
    let intent: NativeTextIntent;
    try {
      const { message, model, clientRequestId } = validateNativeTextProposal(
        {
          message: data.message,
          model: data.model,
          clientRequestId: data.clientRequestId,
        },
        this.pricing,
      );
      if (model !== data.model || clientRequestId !== data.clientRequestId)
        return invalid();
      intent = Object.freeze({
        message,
        model,
        clientRequestId,
        maxCreditCost: 0,
      });
    } catch {
      return invalid();
    }
    try {
      if (this.pricing.getModelConfig(intent.model)?.cost !== 0) return price();
      const proof = await this.authority.prove(actor, intent);
      const now = this.now();
      if (
        !Number.isSafeInteger(now) ||
        !proof ||
        proof.accountId !== actor.accountId ||
        proof.sessionId !== actor.sessionId ||
        !isUnprojectedPersonalScope(proof.scope) ||
        proof.model !== intent.model ||
        proof.clientRequestId !== intent.clientRequestId ||
        proof.message !== intent.message ||
        proof.controls !== CONTROL ||
        !Number.isSafeInteger(proof.expiresAt) ||
        proof.expiresAt <= now ||
        proof.expiresAt - now > MAX_PROOF_LIFETIME_MS
      )
        return policy();
      if (this.pricing.getModelConfig(intent.model)?.cost !== 0) return price();
      return Object.freeze({
        state: "prepared",
        principal: actor,
        intent,
        controls: CONTROL,
        proofExpiresAt: proof.expiresAt,
      });
    } catch {
      return policy();
    }
  }
}
