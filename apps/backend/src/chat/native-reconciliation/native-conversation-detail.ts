import type { DataSource } from "typeorm";
import type {
  NativeConversationPrincipal,
  NativeConversationScopeReader,
} from "./native-recent-conversations";
import { isUnprojectedPersonalScope } from "./request-status";

export const DETAIL_MESSAGES = 25;
export const DETAIL_CHARACTERS = 1024;
export const canonicalConversationId = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length === 36 &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(value);

type DetailTurn = {
  role: "user" | "assistant";
  text: string;
  truncated: boolean;
};
export type NativeConversationDetail = {
  version: 1;
  publicId: string;
  messages: DetailTurn[];
  hasEarlier: boolean;
};

// One primary snapshot for object and messages. The LEFT JOIN permits an
// authorized empty conversation. Only classic text turns, not alternatives,
// video, files, meta, sources, context summaries or requests, are selected.
// Bound the DB → process payload too; conversations may contain MEDIUMTEXT.
const query = `
  SELECT c.publicId AS publicId, m.id AS turnId, m.sender AS sender,
         SUBSTR(m.content, 1, ?) AS body
    FROM conversation AS c
    LEFT JOIN messages AS m ON m.conversationId = c.id AND m.userId = c.userId
      AND m.type = 'text' AND m.sender IN ('user', 'bot') AND m.alternativeToMessageId IS NULL
   WHERE c.userId = ? AND c.publicId = ? AND c.projectId IS NULL AND c.archivedAt IS NULL AND c.deletedAt IS NULL
   ORDER BY m.id DESC LIMIT ?`;

// PostgreSQL folds unquoted camelCase names and uses numbered bind slots.
// Same bounded projection and same owner/object checks as the MySQL branch.
const postgresQuery = `
  SELECT c."publicId" AS "publicId", m.id AS "turnId", m.sender AS sender,
         SUBSTR(m.content, 1, $1::int) AS body
    FROM conversation AS c
    LEFT JOIN messages AS m ON m."conversationId" = c.id AND m."userId" = c."userId"
      AND m.type = 'text' AND m.sender IN ('user', 'bot') AND m."alternativeToMessageId" IS NULL
   WHERE c."userId" = $2 AND c."publicId" = $3 AND c."projectId" IS NULL AND c."archivedAt" IS NULL AND c."deletedAt" IS NULL
   ORDER BY m.id DESC LIMIT $4`;

export class PrimaryPersonalConversationDetail {
  constructor(
    private readonly primary: Pick<
      DataSource,
      "createQueryRunner" | "options" | "isInitialized"
    >,
    private readonly scopes: NativeConversationScopeReader,
  ) {}

  private async permitted(principal: NativeConversationPrincipal) {
    const row = await this.scopes.readEffectiveScope(principal);
    return (
      row?.accountId === principal.accountId &&
      row.sessionId === principal.sessionId &&
      isUnprojectedPersonalScope(row.scope)
    );
  }

  async read(
    principal: NativeConversationPrincipal,
    publicId: string,
  ): Promise<NativeConversationDetail | null> {
    const driver = this.primary.options.type;
    if (
      !this.primary.isInitialized ||
      (driver !== "mysql" && driver !== "postgres")
    )
      throw Error("unsupported_native_detail_database");
    if (
      !canonicalConversationId(publicId) ||
      !Number.isSafeInteger(principal.accountId) ||
      principal.accountId < 1 ||
      !principal.sessionId ||
      !(await this.permitted(principal))
    )
      return null;
    const runner = this.primary.createQueryRunner("master");
    let rows: {
      publicId: string;
      turnId: number | null;
      sender: string | null;
      body: string | null;
    }[];
    try {
      await runner.connect();
      rows = await runner.query(driver === "postgres" ? postgresQuery : query, [
        DETAIL_CHARACTERS + 1,
        principal.accountId,
        publicId,
        DETAIL_MESSAGES + 1,
      ]);
    } finally {
      await runner.release();
    }
    if (!Array.isArray(rows) || rows.length > DETAIL_MESSAGES + 1)
      throw Error("invalid_native_detail");
    if (!rows.length || !(await this.permitted(principal))) return null;

    const turns: DetailTurn[] = [];
    let prev = Infinity;
    for (const row of rows) {
      if (row.publicId !== publicId) return null;
      if (
        row.turnId === null &&
        rows.length === 1 &&
        row.body === null &&
        row.sender === null
      )
        break;
      if (
        row.turnId === null ||
        !Number.isSafeInteger(row.turnId) ||
        row.turnId <= 0 ||
        row.turnId >= prev ||
        (row.sender !== "bot" && row.sender !== "user") ||
        typeof row.body !== "string" ||
        row.body.length > 2 * (DETAIL_CHARACTERS + 1)
      )
        throw Error("invalid_native_detail");
      prev = row.turnId;
      const chars = [...row.body];
      if (chars.length > DETAIL_CHARACTERS + 1)
        throw Error("invalid_native_detail");
      const text = chars
        .slice(0, DETAIL_CHARACTERS)
        .join("")
        .replace(/[\p{Cc}\p{Cf}\p{Surrogate}]/gu, (c) =>
          c === "\n" || c === "\t" ? c : " ",
        );
      turns.push({
        role: row.sender === "bot" ? "assistant" : "user",
        text,
        truncated: chars.length > DETAIL_CHARACTERS,
      });
    }
    return {
      version: 1,
      publicId,
      messages: turns.slice(0, DETAIL_MESSAGES).reverse(),
      hasEarlier: turns.length > DETAIL_MESSAGES,
    };
  }
}
