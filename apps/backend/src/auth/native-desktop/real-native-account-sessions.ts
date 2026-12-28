import { createHash, randomBytes } from "node:crypto";
import type { JwtService } from "@nestjs/jwt";
import type {
  AccountDevices,
  AccountVersions,
  ActiveBrowserSessions,
} from "./lab-account-sessions";
import type {
  NativeAccountIdentity,
  NativeCredential,
} from "./native-http.module";
import type { NativeDisplayNamePermission } from "../../profile/native-display-name";
import {
  NATIVE_DISPLAY_NAME_GRANT,
  WORKSPACE_GRANT,
  allowsAccountRead,
  knownNativeAccountGrant,
  type NativeAccountGrant,
  type AccountSessions,
  type CodeStore,
  type Principal,
} from "./native-login";

export const NATIVE_ACCOUNT_TTL_SECONDS = 900;
export const NATIVE_WORKSPACE_TTL_SECONDS = 30 * 24 * 60 * 60;
const webSessionId = /^[a-f0-9]{64}$/;
const nativeSession = /^native:([a-f0-9]{64})$/;
const tokenShape = /^gx-native\.[A-Za-z0-9_-]{43}$/;
const jwtShape = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const positive = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const version = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
interface Claims {
  sub?: unknown;
  exp?: unknown;
  sessionVersion?: unknown;
}
interface Row {
  accountId: number;
  grant?: NativeAccountGrant;
  parentSessionId: string;
  parentVersion: number;
  expiresAtMs: number;
  audience: string;
  listed?: true;
}

function verifyRow(raw: string, audience: string): Row | null {
  let row: Partial<Row> | null;
  try {
    row = JSON.parse(raw) as Partial<Row> | null;
  } catch {
    throw new Error("invalid_native_session_record");
  }
  if (
    !row ||
    (row.grant !== undefined && !knownNativeAccountGrant(row.grant)) ||
    !positive(row.accountId) ||
    !webSessionId.test(row.parentSessionId ?? "") ||
    !version(row.parentVersion) ||
    !positive(row.expiresAtMs) ||
    row.audience !== audience
  )
    return null;
  return row as Row;
}

/** Dedicated sessions; never enable this bearer in the web JWT strategy.
 * Native TTL/revocation is shared through Redis; parent Account verification
 * always uses an authoritative Account session lookup, not a local cache. */
export class RealNativeAccountSessions
  implements NativeAccountIdentity, AccountSessions<NativeCredential>
{
  constructor(
    private readonly jwt: Pick<JwtService, "verifyAsync">,
    private readonly browser: ActiveBrowserSessions & AccountVersions,
    private readonly sessions: CodeStore,
    private readonly audience: string,
    private readonly now: () => number = Date.now,
    private readonly displayNameWrite = false,
    private readonly workspace = false,
    private readonly devices?: AccountDevices,
  ) {}

  private async active(p: Principal) {
    if (!p || !positive(p.accountId) || !webSessionId.test(p.sessionId))
      return null;
    const row = await this.browser.findActive(
      p.accountId,
      p.sessionId,
      this.now(),
    );
    return row &&
      row.accountId === p.accountId &&
      row.sessionId === p.sessionId &&
      version(row.sessionVersion) &&
      positive(row.expiresAtMs) &&
      row.expiresAtMs > this.now()
      ? row
      : null;
  }

  async fromBrowserCookie(cookie: string): Promise<Principal | null> {
    if (
      typeof cookie !== "string" ||
      cookie.length > 4096 ||
      !jwtShape.test(cookie)
    )
      return null;
    let signed: Claims;
    try {
      signed = await this.jwt.verifyAsync<Claims>(cookie, {
        algorithms: ["HS256"],
        ignoreExpiration: false,
        clockTimestamp: Math.floor(this.now() / 1000),
      });
    } catch {
      return null;
    }
    const verifiedVersion = signed?.sessionVersion ?? 0;
    if (
      !positive(signed?.sub) ||
      !positive(signed.exp) ||
      signed.exp <= Math.floor(this.now() / 1000) ||
      !version(verifiedVersion)
    )
      return null;
    const principal = { accountId: signed.sub, sessionId: sha(cookie) };
    const row = await this.active(principal);
    return row?.sessionVersion === verifiedVersion &&
      row.expiresAtMs === signed.exp * 1000
      ? principal
      : null;
  }

  async issueForActiveBrowserSession(
    p: Principal,
    grant?: NativeAccountGrant,
  ): Promise<NativeCredential | null> {
    if (
      (grant !== undefined && !knownNativeAccountGrant(grant)) ||
      (grant === NATIVE_DISPLAY_NAME_GRANT && !this.displayNameWrite) ||
      (grant === WORKSPACE_GRANT && !this.workspace)
    )
      return null;
    const parent = await this.active(p);
    if (!parent) return null;
    const issuedAt = this.now();
    const accessToken = "gx-native." + randomBytes(32).toString("base64url");
    const sessionDigest = sha(accessToken);
    const listed = grant === WORKSPACE_GRANT && !!this.devices;
    const row: Row = {
      accountId: parent.accountId,
      parentSessionId: parent.sessionId,
      parentVersion: parent.sessionVersion,
      expiresAtMs:
        grant === WORKSPACE_GRANT
          ? issuedAt + NATIVE_WORKSPACE_TTL_SECONDS * 1000
          : Math.min(
              parent.expiresAtMs,
              issuedAt + NATIVE_ACCOUNT_TTL_SECONDS * 1000,
            ),
      audience: this.audience,
      ...(grant ? { grant } : {}),
      ...(listed ? { listed: true as const } : {}),
    };
    const raw = JSON.stringify(row),
      ttl = row.expiresAtMs - issuedAt;
    if (ttl < 1000 || !(await this.sessions.create(sessionDigest, raw, ttl)))
      return null;
    try {
      const current = await this.active(p);
      const expiresInSeconds = Math.floor(
        (row.expiresAtMs - this.now()) / 1000,
      );
      if (
        current?.sessionVersion === parent.sessionVersion &&
        current.expiresAtMs === parent.expiresAtMs &&
        expiresInSeconds > 0
      ) {
        if (listed)
          await this.devices?.add({
            id: sessionDigest,
            accountId: row.accountId,
            sessionVersion: row.parentVersion,
            createdAtMs: issuedAt,
            expiresAtMs: row.expiresAtMs,
          });
        return { accessToken, expiresInSeconds };
      }
    } catch (err) {
      await this.sessions.deleteIfLiveAndEqual(sessionDigest, raw);
      throw err;
    }
    await this.sessions.deleteIfLiveAndEqual(sessionDigest, raw);
    return null;
  }

  async fromNativeBearer(token: string): Promise<Principal | null> {
    if (typeof token !== "string" || !tokenShape.test(token)) return null;
    const key = sha(token);
    const row = await this.liveNativeRow(key);
    return row
      ? { accountId: row.accountId, sessionId: "native:" + key }
      : null;
  }

  /** Trusted effective scope of a previously authenticated session. The grant
   * comes only from an approved grant's Redis record, never from an ID, header,
   * absence of project selection, newly enabled option, or ambient web JWT. */
  async permitsProfileRead(p: Principal, kind: "profile" | "usage") {
    if (!p || !positive(p.accountId) || typeof p.sessionId !== "string")
      return false;
    const key = nativeSession.exec(p.sessionId)?.[1];
    if (!key) return false;
    const row = await this.liveNativeRow(key);
    return (
      !!row &&
      row.accountId === p.accountId &&
      allowsAccountRead(row.grant, kind)
    );
  }

  async permitsWorkspace(p: Principal): Promise<boolean> {
    if (
      !this.workspace ||
      !p ||
      !positive(p.accountId) ||
      typeof p.sessionId !== "string"
    )
      return false;
    const key = nativeSession.exec(p.sessionId)?.[1];
    if (!key) return false;
    const row = await this.liveNativeRow(key);
    return row?.accountId === p.accountId && row.grant === WORKSPACE_GRANT;
  }

  async readDisplayNamePermission(
    p: Principal,
  ): Promise<NativeDisplayNamePermission | null> {
    if (
      !this.displayNameWrite ||
      !p ||
      !positive(p.accountId) ||
      typeof p.sessionId !== "string" ||
      p.sessionId.length !== 71
    )
      return null;
    const key = nativeSession.exec(p.sessionId)?.[1];
    if (!key) return null;
    const row = await this.liveNativeRow(key);
    return row?.accountId === p.accountId &&
      row.grant === NATIVE_DISPLAY_NAME_GRANT
      ? {
          accountId: row.accountId,
          sessionId: p.sessionId,
          scope: NATIVE_DISPLAY_NAME_GRANT,
          parentSessionId: row.parentSessionId,
          parentSessionVersion: row.parentVersion,
          expiresAtMs: row.expiresAtMs,
        }
      : null;
  }

  async stillAllowsDisplayNameWrite(
    proof: NativeDisplayNamePermission,
  ): Promise<boolean> {
    // DB owner and parent session are already locked and rechecked by the
    // write service. Do not create another DB connection under those locks.
    if (
      !this.displayNameWrite ||
      proof?.scope !== NATIVE_DISPLAY_NAME_GRANT ||
      !positive(proof.accountId) ||
      typeof proof.sessionId !== "string" ||
      proof.sessionId.length !== 71
    )
      return false;
    const key = nativeSession.exec(proof.sessionId)?.[1];
    if (!key) return false;
    const raw = await this.sessions.readLive(key);
    if (!raw) return false;
    const row = verifyRow(raw, this.audience);
    return (
      !!row &&
      row.grant === NATIVE_DISPLAY_NAME_GRANT &&
      row.accountId === proof.accountId &&
      row.parentSessionId === proof.parentSessionId &&
      row.parentVersion === proof.parentSessionVersion &&
      row.expiresAtMs === proof.expiresAtMs &&
      row.expiresAtMs > this.now()
    );
  }

  async readEffectiveScope(p: Principal) {
    if (!p || !positive(p.accountId) || typeof p.sessionId !== "string")
      return null;
    const key = nativeSession.exec(p.sessionId)?.[1];
    if (!key) return null;
    const row = await this.liveNativeRow(key);
    return row?.accountId === p.accountId &&
      allowsAccountRead(row.grant, "history")
      ? {
          accountId: row.accountId,
          sessionId: "native:" + key,
          scope: { kind: "personal" as const, projectId: null },
        }
      : null;
  }

  private async liveNativeRow(key: string): Promise<Row | null> {
    const raw = await this.sessions.readLive(key);
    if (raw === null) return null;
    const row = verifyRow(raw, this.audience);
    if (!row || row.expiresAtMs <= this.now()) return null;
    if (!(await this.stillApproved(row, key))) return null;
    // Linearize authentication after the DB check; a completed revoke on any
    // replica is visible to all later requests, including after reboot.
    if (
      (await this.sessions.readLive(key)) !== raw ||
      row.expiresAtMs <= this.now()
    )
      return null;
    return row;
  }

  private async stillApproved(row: Row, key: string): Promise<boolean> {
    if (row.grant === WORKSPACE_GRANT && row.listed)
      return (
        (await this.active({ accountId: row.accountId, sessionId: key }))
          ?.sessionVersion === row.parentVersion
      );
    if (row.grant === WORKSPACE_GRANT)
      return (
        (await this.browser.findVersion(row.accountId)) === row.parentVersion
      );
    const parent = await this.active({
      accountId: row.accountId,
      sessionId: row.parentSessionId,
    });
    return (
      parent?.sessionVersion === row.parentVersion &&
      parent.expiresAtMs >= row.expiresAtMs
    );
  }

  async revokeCurrentNativeSession(p: Principal): Promise<void> {
    if (!p || !positive(p.accountId)) return;
    const key = nativeSession.exec(p.sessionId)?.[1];
    if (!key) return;
    const raw = await this.sessions.readLive(key);
    if (
      raw === null ||
      verifyRow(raw, this.audience)?.accountId !== p.accountId
    )
      return;
    await this.sessions.deleteIfLiveAndEqual(key, raw);
    if (verifyRow(raw, this.audience)?.listed)
      await this.devices?.remove(p.accountId, key);
  }
}
