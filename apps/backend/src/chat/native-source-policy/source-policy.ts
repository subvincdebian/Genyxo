/**
 * P05 authorization boundary. Does not open a source, instantiate a provider,
 * authorize an ordinary chat, or send anything.
 */
export interface AccountSession {
  readonly accountId: number;
  readonly tenantId: string;
  readonly sessionId: string;
}

export interface ApprovedFragmentSet {
  readonly sourceId: string;
  readonly sourceVersion: string;
  /** An immutable opaque identity for the exact ordered bytes/ranges in the preview. */
  readonly fragmentSetId: string;
}

export interface ExactRecipient {
  readonly recipientId: string;
  readonly modelId: string;
  /** Catalog identity/version of the actual connector configuration, not a URL or secret. */
  readonly dispatchProfileId: string;
  readonly dispatchProfileVersion: string;
}

export interface GrantScope extends AccountSession, ExactRecipient {
  readonly projectId: string;
  readonly requestId: string;
  readonly attachments: ReadonlyArray<ApprovedFragmentSet>;
}

const forbiddenCapabilities = [
  "fallback",
  "retry",
  "redirect",
  "tools",
  "plugins",
  "webSearch",
  "memory",
  "codeExecution",
  "scheduledWork",
  "sharedHistory",
  "persistSharedConversation",
] as const;
type Capability = (typeof forbiddenCapabilities)[number];

export interface TrustedDispatchPlan extends GrantScope {
  /** These are properties of the effective server route, NOT client settings. */
  readonly channel: "desktop" | "web";
  readonly mode: "restricted-ephemeral-v1" | "regular";
  readonly attempt: "initial" | "fallback" | "retry";
  readonly delivery: "direct" | "relayed" | "unknown";
  /** Explicit false is required for every key; omissions deny. */
  readonly capabilities: Partial<Readonly<Record<Capability, boolean>>>;
}

export interface SourceAuthorizationAuthority {
  /**
   * Resolve an authorized Account/tenant/session/project, a trusted snapshot
   * manifest and the final server route for this request. No raw payload or
   * provider lookup/call. Never use client-proposed scope as proof.
   */
  resolveDispatch(
    principal: AccountSession,
    requestId: string,
  ): Promise<TrustedDispatchPlan | null>;
  /**
   * ONE atomic comparison/consumption at handoff.
   * In its authoritative transaction this must verify an existing pending
   * grant, exact canonical scope, authoritative TTL, not revoked or consumed,
   * active Account/tenant/session and project/source ACL, current immutable
   * version and fragment manifest, and the same current recipient profile and
   * restrictions. Integrators must not implement GET + DELETE or compare to
   * stale caches. Unknown, stale or gone all return denied, without consuming.
   */
  consumeIfCurrent(
    grantId: string,
    scope: GrantScope,
  ): Promise<"consumed" | "denied">;
}

export type AuthorizationDecision =
  { state: "authorized" } | { state: "disabled" | "denied" | "unavailable" };

const id = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value);
const model = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9._:/-]{1,128}$/.test(value);
const requestKey = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(value);
const grantKey = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{43}$/.test(value);
const accountId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function verifiedPrincipal(value: AccountSession): AccountSession | null {
  if (
    !value ||
    !accountId(value.accountId) ||
    !id(value.tenantId) ||
    !id(value.sessionId)
  )
    return null;
  // Copy primitives from the guard before the asynchronous lookup.
  return {
    accountId: value.accountId,
    tenantId: value.tenantId,
    sessionId: value.sessionId,
  };
}

function scopeFor(
  plan: TrustedDispatchPlan,
  peer: AccountSession,
  requestId: string,
): GrantScope | null {
  if (
    plan.accountId !== peer.accountId ||
    plan.tenantId !== peer.tenantId ||
    plan.sessionId !== peer.sessionId ||
    plan.requestId !== requestId ||
    plan.channel !== "desktop" ||
    plan.mode !== "restricted-ephemeral-v1" ||
    plan.attempt !== "initial" ||
    plan.delivery !== "direct" ||
    !plan.capabilities ||
    forbiddenCapabilities.some(
      (k) =>
        !Object.hasOwn(plan.capabilities, k) || plan.capabilities[k] !== false,
    ) ||
    !id(plan.projectId) ||
    !id(plan.recipientId) ||
    !model(plan.modelId) ||
    !id(plan.dispatchProfileId) ||
    !id(plan.dispatchProfileVersion) ||
    !Array.isArray(plan.attachments) ||
    plan.attachments.length < 1 ||
    plan.attachments.length > 20
  )
    return null;

  const distinct = new Set<string>();
  const attachments: ApprovedFragmentSet[] = [];
  // The approved preview can order sources deliberately. Compare order, never union.
  for (const attachment of plan.attachments as ReadonlyArray<ApprovedFragmentSet>) {
    if (
      !attachment ||
      !id(attachment.sourceId) ||
      !id(attachment.sourceVersion) ||
      !id(attachment.fragmentSetId) ||
      distinct.has(attachment.sourceId)
    )
      return null;
    distinct.add(attachment.sourceId);
    attachments.push({
      sourceId: attachment.sourceId,
      sourceVersion: attachment.sourceVersion,
      fragmentSetId: attachment.fragmentSetId,
    });
  }

  return {
    ...peer,
    projectId: plan.projectId,
    requestId,
    attachments,
    recipientId: plan.recipientId,
    modelId: plan.modelId,
    dispatchProfileId: plan.dispatchProfileId,
    dispatchProfileVersion: plan.dispatchProfileVersion,
  };
}

export class NativeSourcePolicy {
  constructor(
    private readonly authority: SourceAuthorizationAuthority,
    private readonly config: { readonly enabled?: boolean } = {},
  ) {}

  /** Intended for the final restricted dispatch gate; never cache a yes or use in another turn. */
  async authorize(
    principal: AccountSession,
    requestId: string,
    grantId: string,
  ): Promise<AuthorizationDecision> {
    if (this.config.enabled !== true) return { state: "disabled" };
    const peer = verifiedPrincipal(principal);
    if (!peer || !requestKey(requestId) || !grantKey(grantId))
      return { state: "denied" };

    try {
      const plan = await this.authority.resolveDispatch(peer, requestId);
      const expected = plan && scopeFor(plan, peer, requestId);
      if (!expected) return { state: "denied" };
      return (await this.authority.consumeIfCurrent(grantId, expected)) ===
        "consumed"
        ? { state: "authorized" }
        : { state: "denied" };
    } catch {
      // If consume may have reached the store, treat the outcome as unknown.
      // Never retry a grant or downgrade to ordinary chat to recover.
      return { state: "unavailable" };
    }
  }
}
