export type RequestPhase = "processing" | "complete" | "failed" | "unknown";
export type CreditStatus =
  | { state: "unknown" }
  | {
      state: "known";
      chargedCredits: string;
      source: "settled_request_ledger";
    };

export interface RequestStatus {
  clientRequestId: string;
  phase: RequestPhase;
  conversationId: number | null;
  messageId: number | null;
  credits: CreditStatus;
}

export type RequestScope =
  | { kind: "personal"; projectId: null }
  | { kind: "organization"; orgId: string }
  | { kind: "project"; projectId: number }
  | { kind: "unknown" };

export function isUnprojectedPersonalScope(
  scope: unknown,
): scope is { kind: "personal"; projectId: null } {
  if (!scope || typeof scope !== "object") return false;
  const fields = scope as Record<string, unknown>;
  return (
    Object.keys(fields).length === 2 &&
    Object.hasOwn(fields, "kind") &&
    Object.hasOwn(fields, "projectId") &&
    fields.kind === "personal" &&
    fields.projectId === null
  );
}

/** These are read ports, not ChatService/WorkspaceService command ports. */
export interface OwnedRequestReader {
  find(
    userId: number,
    key: string,
  ): Promise<{
    ownerId: number;
    requestKey: string;
    /** Verified by server-side provenance, not inferred from the owner's ID. */
    scope: RequestScope;
    phase: unknown;
    conversationId: unknown;
    messageId: unknown;
  } | null>;
  canReadConversation(userId: number, conversationId: number): Promise<boolean>;
  canReadMessage(
    userId: number,
    conversationId: number,
    messageId: number,
  ): Promise<boolean>;
}

export interface SettledChargeReader {
  /** A finalized NET charge including refunds, tied to this exact request.
   * Ambiguous, provisional or uncorrelated entries must yield null, never zero. */
  findFinal(
    userId: number,
    key: string,
  ): Promise<{
    ownerId: number;
    requestKey: string;
    scope: RequestScope;
    chargedCredits: string;
  } | null>;
}

export class BadStatusKey extends Error {}
export function validRequestId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z\d_-]{8,64}$/.test(id);
}
const positiveId = (x: unknown): x is number =>
  typeof x === "number" && Number.isSafeInteger(x) && x > 0;

export class NativeRequestStatus {
  constructor(
    private readonly records: OwnedRequestReader,
    private readonly ledger?: SettledChargeReader,
  ) {}

  async read(userId: number, key: string): Promise<RequestStatus | null> {
    if (!validRequestId(key) || !positiveId(userId))
      throw new BadStatusKey("invalid_request");
    const row = await this.records.find(userId, key);
    if (
      !row ||
      row.ownerId !== userId ||
      row.requestKey !== key ||
      !isUnprojectedPersonalScope(row.scope)
    )
      return null;
    const phase =
      row.phase === "processing" ||
      row.phase === "complete" ||
      row.phase === "failed"
        ? row.phase
        : "unknown";
    let conversationId: number | null = null;
    let messageId: number | null = null;
    if (positiveId(row.conversationId)) {
      if (!(await this.records.canReadConversation(userId, row.conversationId)))
        return null;
      conversationId = row.conversationId;
      if (
        positiveId(row.messageId) &&
        phase === "complete" &&
        (await this.records.canReadMessage(
          userId,
          conversationId,
          row.messageId,
        ))
      )
        messageId = row.messageId;
    }
    let credits: CreditStatus = { state: "unknown" };
    if (this.ledger) {
      const charge = await this.ledger.findFinal(userId, key);
      if (
        charge?.ownerId === userId &&
        charge.requestKey === key &&
        isUnprojectedPersonalScope(charge.scope) &&
        typeof charge.chargedCredits === "string" &&
        /^(0|[1-9]\d{0,17})(\.\d{1,12})?$/.test(charge.chargedCredits)
      ) {
        credits = {
          state: "known",
          chargedCredits: charge.chargedCredits,
          source: "settled_request_ledger",
        };
      }
    }
    return { clientRequestId: key, phase, conversationId, messageId, credits };
  }
}
