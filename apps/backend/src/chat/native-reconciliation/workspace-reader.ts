import { IsNull } from "typeorm";
import type { Repository } from "typeorm";
import type { Conversation } from "../conversation.entity";
import type { Message } from "../message.entity";
import type { WorkspaceRecord } from "../workspace/workspace-record.entity";
import { isUnprojectedPersonalScope } from "./request-status";
import type { OwnedRequestReader, RequestScope } from "./request-status";

/** Proof captured by the accepting server. Old Workspace records do not
 * carry this provenance; never derive it from request JSON or ownerId. */
export interface RequestScopeProofReader {
  find(
    userId: number,
    key: string,
  ): Promise<{
    ownerId: number;
    requestKey: string;
    recordId: number;
    scope: RequestScope;
  } | null>;
}

const object = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

/** Existing WorkspaceRecord: no extra table or write. Supply master-side repositories;
 * do not consult a lagging read replica when reconciling an interrupted submission. */
export class WorkspaceRequestReader implements OwnedRequestReader {
  constructor(
    private readonly records: Pick<Repository<WorkspaceRecord>, "findOne">,
    private readonly conversations: Pick<Repository<Conversation>, "existsBy">,
    private readonly messages: Pick<Repository<Message>, "existsBy">,
    private readonly scopeProof?: RequestScopeProofReader,
  ) {}

  async find(ownerId: number, requestKey: string) {
    const proof = await this.scopeProof?.find(ownerId, requestKey);
    if (
      !proof ||
      proof.ownerId !== ownerId ||
      proof.requestKey !== requestKey ||
      !Number.isSafeInteger(proof.recordId) ||
      proof.recordId <= 0 ||
      !isUnprojectedPersonalScope(proof.scope)
    )
      return null;
    const row = await this.records.findOne({
      where: { userId: ownerId, kind: "request", recordKey: requestKey },
      select: { id: true, userId: true, recordKey: true, data: true },
    });
    if (
      !row ||
      row.id !== proof.recordId ||
      row.userId !== ownerId ||
      row.recordKey !== requestKey
    )
      return null;
    const data = object(row.data);
    // WorkspaceService.completeRequest nests result; failed rows currently discard IDs.
    // Never serialize result, botReply, prompt/hash, model output, or creditsLeft.
    const result = object(data.result);
    return {
      ownerId: row.userId,
      requestKey: row.recordKey,
      scope: proof.scope,
      phase: data.status,
      conversationId:
        data.status === "complete"
          ? result.conversationId
          : data.conversationId,
      messageId: data.status === "complete" ? result.messageId : null,
    };
  }

  canReadConversation(userId: number, id: number) {
    return this.conversations.existsBy({ userId, id, projectId: IsNull() });
  }

  canReadMessage(userId: number, conversationId: number, id: number) {
    return this.messages.existsBy({
      userId,
      conversationId,
      id,
      sender: "bot",
    });
  }
}
