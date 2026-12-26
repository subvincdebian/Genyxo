import type { DataSource } from "typeorm";
import {
  NATIVE_DISPLAY_NAME_GRANT,
  type Principal,
} from "../auth/native-desktop/native-login";
import type { RedisCacheService } from "../common/redis-cache.service";
import { AuthSession } from "../users/auth-session.entity";
import { User } from "../users/user.entity";

export { NATIVE_DISPLAY_NAME_GRANT };
export interface NativeDisplayNamePermission extends Principal {
  readonly scope: typeof NATIVE_DISPLAY_NAME_GRANT;
  readonly parentSessionId: string;
  readonly parentSessionVersion: number;
  readonly expiresAtMs: number;
}

export interface NativeDisplayNameAuthority {
  /** Trusted Account adapter checks the current server-held native grant, not
   * sign-in, profile/history read scope, launcher options or client fields. */
  readDisplayNamePermission(
    principal: Principal,
  ): Promise<NativeDisplayNamePermission | null>;
  /** Same grant must still be live in shared native-session storage. No new DB
   * transaction/connection inside this check: the account/session are locked. */
  stillAllowsDisplayNameWrite(
    permission: NativeDisplayNamePermission,
  ): Promise<boolean>;
}

type Input = { name: string; expectedName: string | null };
export type NativeDisplayNameResult =
  | { status: "saved" | "unchanged"; name: string }
  | { status: "conflict" | "invalid" | "denied" | "unavailable" };
export type NativeDisplayNameBaseline =
  | { status: "ready"; version: 1; expectedName: string | null }
  | { status: "conflict" | "denied" | "unavailable" };

const id = (s: unknown): s is string =>
  typeof s === "string" && /^[a-f0-9]{64}$/u.test(s) && s.length === 64;
const unsafe = /[<>\p{Cc}\p{Cs}\p{Bidi_Control}]/u;
const validBaseline = (value: unknown): value is string | null =>
  value === null ||
  (typeof value === "string" &&
    value.length <= 510 &&
    [...value].length <= 255 &&
    !unsafe.test(value));

export function nativeDisplayNameInput(value: unknown): Input | null {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !Object.hasOwn(value, "name") ||
    !Object.hasOwn(value, "expectedName")
  )
    return null;
  const { name, expectedName } = value as Record<string, unknown>;
  // Existing SSO accounts may have a 255-character name or a DB NULL.
  // Keep the expected value byte-for-byte; normalize only the proposed value.
  if (
    typeof name !== "string" ||
    name.length > 120 ||
    !validBaseline(expectedName)
  )
    return null;
  const cleaned = name.trim().normalize("NFC");
  const chars = [...cleaned].length;
  if (chars < 2 || chars > 50 || unsafe.test(cleaned)) return null;
  return { name: cleaned, expectedName };
}

function hasCurrentPermission(
  proof: NativeDisplayNamePermission | null,
  p: Principal,
  now: number,
): proof is NativeDisplayNamePermission {
  return (
    !!proof &&
    proof.scope === NATIVE_DISPLAY_NAME_GRANT &&
    proof.accountId === p.accountId &&
    proof.sessionId === p.sessionId &&
    id(proof.parentSessionId) &&
    Number.isSafeInteger(proof.parentSessionVersion) &&
    proof.parentSessionVersion >= 0 &&
    Number.isSafeInteger(proof.expiresAtMs) &&
    proof.expiresAtMs > now
  );
}

/** Composition-only service. No route, grant issuance or write UI here.
 * A profile-read session must not be passed as a write permission. */
export class NativeDisplayNameService {
  constructor(
    private readonly primary: Pick<
      DataSource,
      "isInitialized" | "options" | "createQueryRunner"
    >,
    private readonly authority: NativeDisplayNameAuthority,
    private readonly profileCache: Pick<RedisCacheService, "del">,
    private readonly now: () => number = Date.now,
  ) {}

  private validPrincipal(p: Principal) {
    return (
      Number.isSafeInteger(p?.accountId) &&
      p.accountId > 0 &&
      typeof p.sessionId === "string" &&
      p.sessionId.length === 71 &&
      p.sessionId.startsWith("native:") &&
      id(p.sessionId.slice(7))
    );
  }
  private supportedPrimary() {
    return (
      this.primary.isInitialized &&
      (this.primary.options.type === "mysql" ||
        this.primary.options.type === "postgres")
    );
  }
  async baseline(p: Principal): Promise<NativeDisplayNameBaseline> {
    if (!this.validPrincipal(p)) return { status: "denied" };
    if (!this.supportedPrimary()) return { status: "unavailable" };
    try {
      const proof = await this.authority.readDisplayNamePermission(p);
      if (!hasCurrentPermission(proof, p, this.now()))
        return { status: "denied" };
      const runner = this.primary.createQueryRunner("master");
      let owner: User | null;
      try {
        await runner.connect();
        owner = await runner.manager.findOne(User, {
          where: { id: p.accountId },
          select: ["id", "name", "sessionVersion"],
        });
      } finally {
        await runner.release();
      }
      if (
        !owner ||
        owner.id !== p.accountId ||
        owner.sessionVersion !== proof.parentSessionVersion ||
        (await this.authority.stillAllowsDisplayNameWrite(proof)) !== true ||
        !hasCurrentPermission(proof, p, this.now())
      )
        return { status: "denied" };
      const expectedName = owner.name ?? null;
      return validBaseline(expectedName)
        ? { status: "ready", version: 1, expectedName }
        : { status: "conflict" };
    } catch {
      return { status: "unavailable" };
    }
  }

  async change(p: Principal, value: unknown): Promise<NativeDisplayNameResult> {
    const input = nativeDisplayNameInput(value);
    if (!input) return { status: "invalid" };
    if (!this.validPrincipal(p)) return { status: "denied" };
    if (!this.supportedPrimary()) return { status: "unavailable" };

    let outcome: NativeDisplayNameResult;
    try {
      const proof = await this.authority.readDisplayNamePermission(p);
      if (!hasCurrentPermission(proof, p, this.now()))
        return { status: "denied" };
      outcome = await this.updateOnPrimary(p, proof, input);
    } catch {
      // A driver/commit or storage failure never auto-replays a mutation.
      // The UI must refresh a primary read before offering another save.
      return { status: "unavailable" };
    }
    if (outcome.status === "saved") {
      try {
        await this.profileCache.del("user_profile:" + p.accountId);
      } catch {
        /* DB has committed. Do not turn success into a duplicate write. */
      }
    }
    return outcome;
  }

  private async updateOnPrimary(
    p: Principal,
    proof: NativeDisplayNamePermission,
    input: Input,
  ): Promise<NativeDisplayNameResult> {
    const runner = this.primary.createQueryRunner("master");
    try {
      await runner.connect();
      await runner.startTransaction();
      const result = await this.lockAndChange(p, proof, input, runner.manager);
      if (result.status === "saved") await runner.commitTransaction();
      else await runner.rollbackTransaction();
      return result;
    } catch (error) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }

  private async lockAndChange(
    p: Principal,
    proof: NativeDisplayNamePermission,
    input: Input,
    manager: ReturnType<DataSource["createQueryRunner"]>["manager"],
  ): Promise<NativeDisplayNameResult> {
    const row = await manager.findOne(User, {
      where: { id: p.accountId },
      select: ["id", "name", "sessionVersion"],
      lock: { mode: "pessimistic_write" },
    });
    if (
      !row ||
      row.id !== p.accountId ||
      row.sessionVersion !== proof.parentSessionVersion
    )
      return { status: "denied" };
    const session = await manager.findOne(AuthSession, {
      where: { id: proof.parentSessionId, userId: p.accountId },
      select: ["id", "userId", "sessionVersion", "revokedAt", "expiresAt"],
      lock: { mode: "pessimistic_write" },
    });
    const revalidated = await this.authority.stillAllowsDisplayNameWrite(proof);
    if (
      !session ||
      session.id !== proof.parentSessionId ||
      session.userId !== p.accountId ||
      session.sessionVersion !== row.sessionVersion ||
      session.revokedAt !== null ||
      !(session.expiresAt instanceof Date) ||
      session.expiresAt.getTime() < proof.expiresAtMs ||
      revalidated !== true ||
      !hasCurrentPermission(proof, p, this.now())
    )
      return { status: "denied" };
    const prior = row.name ?? null;
    if (prior !== input.expectedName) return { status: "conflict" };
    if (prior === input.name) return { status: "unchanged", name: input.name };
    const changed = await manager.update(
      User,
      { id: p.accountId },
      { name: input.name },
    );
    if (changed.affected !== 1)
      throw Error("native_display_name_update_failed");
    return { status: "saved", name: input.name };
  }
}
