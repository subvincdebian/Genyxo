import { IsNull, Not } from "typeorm";
import type { DataSource } from "typeorm";
import { Conversation } from "../conversation.entity";
import { isUnprojectedPersonalScope } from "./request-status";

export const MAX_NATIVE_RECENT = 25;
const MAX_TITLE = 120;
const PUBLIC_ID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;

export interface NativeConversationPrincipal {
  readonly accountId: number;
  readonly sessionId: string;
}

/** Server-owned current effective scope, never derived from client headers,
 * account ID alone, an absent project parameter, or a lagging replica. */
export interface NativeConversationScopeReader {
  readEffectiveScope(principal: NativeConversationPrincipal): Promise<{
    readonly accountId: number;
    readonly sessionId: string;
    readonly scope: unknown;
  } | null>;
}

export interface NativeRecentConversations {
  readonly version: 1;
  readonly conversations: readonly {
    readonly publicId: string;
    readonly title: string;
    readonly lastActivityAt: string;
  }[];
  readonly hasMore: boolean;
}

function samePersonalScope(
  evidence: Awaited<
    ReturnType<NativeConversationScopeReader["readEffectiveScope"]>
  >,
  principal: NativeConversationPrincipal,
): boolean {
  return (
    !!evidence &&
    evidence.accountId === principal.accountId &&
    evidence.sessionId === principal.sessionId &&
    isUnprojectedPersonalScope(evidence.scope)
  );
}

function displayTitle(value: string): string {
  // Plain text only; suppress directional/format controls and bound the response.
  const clean = value.replace(/[\p{Cc}\p{Cf}\p{Surrogate}]/gu, " ").trim();
  let title = "";
  for (const character of clean) {
    if (title.length + character.length > MAX_TITLE) break;
    title += character;
  }
  return title.trimEnd() || "Untitled conversation";
}

/**
 * Strictly read-only projection of Account Conversation rows. The ordinary
 * Workspace list cannot be called here because it backfills public IDs.
 */
export class PrimaryPersonalRecentConversations {
  constructor(
    private readonly dataSource: Pick<DataSource, "createQueryRunner">,
    private readonly scopeReader: NativeConversationScopeReader,
  ) {}

  async read(
    principal: NativeConversationPrincipal,
  ): Promise<NativeRecentConversations | null> {
    if (
      !samePersonalScope(
        await this.scopeReader.readEffectiveScope(principal),
        principal,
      )
    )
      return null;

    // Authorize against the canonical current row, not cached conversation
    // metadata. A project move or archive must take effect in this read.
    const runner = this.dataSource.createQueryRunner("master");
    let rows: Conversation[];
    try {
      await runner.connect();
      rows = await runner.manager.getRepository(Conversation).find({
        where: {
          userId: principal.accountId,
          projectId: IsNull(),
          archivedAt: IsNull(),
          publicId: Not(IsNull()),
        },
        select: {
          id: true,
          publicId: true,
          title: true,
          userId: true,
          projectId: true,
          archivedAt: true,
          lastActivityAt: true,
        },
        order: { lastActivityAt: "DESC", id: "DESC" },
        take: MAX_NATIVE_RECENT + 1,
      });
    } finally {
      await runner.release();
    }

    // Check again before returning anything if the effective scope changed
    // during the read. Every row must meet all claims or produce no response data.
    if (
      !samePersonalScope(
        await this.scopeReader.readEffectiveScope(principal),
        principal,
      )
    )
      return null;
    if (rows.length > MAX_NATIVE_RECENT + 1)
      throw new Error("native_recent_projection_invalid");
    const seen = new Set<string>();
    const projected = rows.map((row) => {
      const { publicId, title, projectId, archivedAt, userId, lastActivityAt } =
        row;
      if (
        userId !== principal.accountId ||
        projectId !== null ||
        archivedAt !== null ||
        typeof publicId !== "string" ||
        publicId.length !== 36 ||
        !PUBLIC_ID.test(publicId) ||
        seen.has(publicId) ||
        typeof title !== "string" ||
        !(lastActivityAt instanceof Date) ||
        !Number.isFinite(lastActivityAt.getTime())
      )
        throw new Error("native_recent_projection_invalid");
      seen.add(publicId);
      return {
        publicId,
        title: displayTitle(title),
        lastActivityAt: lastActivityAt.toISOString(),
      };
    });
    return {
      version: 1,
      conversations: projected.slice(0, MAX_NATIVE_RECENT),
      hasMore: projected.length > MAX_NATIVE_RECENT,
    };
  }
}
