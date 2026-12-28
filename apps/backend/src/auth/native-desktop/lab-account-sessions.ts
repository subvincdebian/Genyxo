import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { JwtService } from "@nestjs/jwt";
import type { EntityManager } from "typeorm";
import { AuthSession } from "../../users/auth-session.entity";
import { User } from "../../users/user.entity";
import type { AccountSessions, Principal } from "./native-login";
import type {
  NativeAccountIdentity,
  NativeCredential,
} from "./native-http.module";

const NATIVE_TTL_MS = 5 * 60_000;
const tokenPattern = /^gx-lab-native\.[a-zA-Z0-9_-]{43}$/;
const nativeIdPattern = /^lab-native:[0-9a-f-]{36}$/;
const browserIdPattern = /^[0-9a-f]{64}$/;
const jwtPattern = /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/;
const sha256 = (token: string) =>
  createHash("sha256").update(token).digest("hex");

interface BrowserSession {
  accountId: number;
  sessionId: string;
  sessionVersion: number;
  expiresAtMs: number;
}

export interface ActiveBrowserSessions {
  /** Use current owner, account version, expiry and revocation from authoritative storage. */
  findActive(
    accountId: number,
    sessionId: string,
    nowMs: number,
  ): Promise<BrowserSession | null>;
}

export interface AccountDevices {
  add(device: {
    id: string;
    accountId: number;
    sessionVersion: number;
    createdAtMs: number;
    expiresAtMs: number;
  }): Promise<void>;
  remove(accountId: number, id: string): Promise<void>;
}

export interface AccountVersions {
  findVersion(accountId: number): Promise<number | null>;
}

interface PrimarySessionData {
  createQueryRunner(mode: "master"): {
    connect(): Promise<unknown>;
    readonly manager: Pick<EntityManager, "findOne" | "insert" | "update">;
    release(): Promise<void>;
  };
}

/** Reads the existing Account schema on the master. Never touches dotenv, writes, or an auth cache. */
export class PrimaryAccountBrowserSessions
  implements ActiveBrowserSessions, AccountVersions, AccountDevices
{
  constructor(private readonly dataSource: PrimarySessionData) {}

  async add(device: Parameters<AccountDevices["add"]>[0]) {
    const createdAt = new Date(device.createdAtMs);
    await this.write((manager) =>
      manager.insert(AuthSession, {
        id: device.id,
        userId: device.accountId,
        deviceId: null,
        sessionVersion: device.sessionVersion,
        userAgent: "Genyxo Desktop",
        ip: "",
        createdAt,
        lastUsedAt: createdAt,
        expiresAt: new Date(device.expiresAtMs),
        revokedAt: null,
      }),
    );
  }

  async remove(accountId: number, id: string) {
    await this.write((manager) =>
      manager.update(
        AuthSession,
        { id, userId: accountId },
        { revokedAt: new Date() },
      ),
    );
  }

  private async write(
    work: (
      manager: Pick<EntityManager, "insert" | "update">,
    ) => Promise<unknown>,
  ) {
    const runner = this.dataSource.createQueryRunner("master");
    try {
      await runner.connect();
      await work(runner.manager);
    } finally {
      await runner.release();
    }
  }

  async findVersion(accountId: number) {
    if (!validAccount(accountId)) return null;
    const runner = this.dataSource.createQueryRunner("master");
    try {
      await runner.connect();
      const user = await runner.manager.findOne(User, {
        where: { id: accountId },
        select: { id: true, sessionVersion: true },
      });
      return user?.id === accountId && validVersion(user.sessionVersion)
        ? user.sessionVersion
        : null;
    } finally {
      await runner.release();
    }
  }

  async findActive(accountId: number, sessionId: string, nowMs: number) {
    if (!validAccount(accountId) || !browserIdPattern.test(sessionId))
      return null;
    const runner = this.dataSource.createQueryRunner("master");
    try {
      await runner.connect();
      const row = await runner.manager.findOne(AuthSession, {
        where: { id: sessionId, userId: accountId },
        relations: { user: true },
        relationLoadStrategy: "join",
        select: {
          id: true,
          userId: true,
          sessionVersion: true,
          expiresAt: true,
          revokedAt: true,
          user: { id: true, sessionVersion: true },
        },
      });
      const expiresAtMs =
        row?.expiresAt instanceof Date ? row.expiresAt.getTime() : NaN;
      if (
        !row ||
        row.id !== sessionId ||
        row.userId !== accountId ||
        row.user?.id !== accountId ||
        row.revokedAt !== null ||
        !Number.isFinite(expiresAtMs) ||
        expiresAtMs <= nowMs ||
        !validVersion(row.sessionVersion) ||
        row.sessionVersion !== row.user.sessionVersion
      )
        return null;
      return {
        accountId,
        sessionId,
        sessionVersion: row.sessionVersion,
        expiresAtMs,
      };
    } finally {
      await runner.release();
    }
  }
}

interface NativeSessionRecord {
  readonly accountId: number;
  readonly sessionId: string;
  readonly browserSessionId: string;
  readonly browserVersion: number;
  readonly tokenDigest: string;
  readonly expiresAtMs: number;
}
export interface LabNativeSessionStore {
  /** Insert only when both digest and native session ID are unique. Never store the bearer. */
  insert(row: NativeSessionRecord, nowMs: number): Promise<boolean>;
  findLive(
    tokenDigest: string,
    nowMs: number,
  ): Promise<NativeSessionRecord | null>;
  revoke(accountId: number, nativeSessionId: string): Promise<void>;
}

/** A bounded, single-process disposable lab store, NOT a production session repository. */
export class EphemeralLabNativeSessions implements LabNativeSessionStore {
  private readonly rows = new Map<string, NativeSessionRecord>();

  async insert(row: NativeSessionRecord, nowMs: number) {
    for (const [key, saved] of this.rows)
      if (saved.expiresAtMs <= nowMs) this.rows.delete(key);
    if (
      this.rows.size >= 100 ||
      this.rows.has(row.tokenDigest) ||
      Array.from(this.rows.values()).some(
        (saved) => saved.sessionId === row.sessionId,
      ) ||
      row.expiresAtMs <= nowMs
    )
      return false;
    this.rows.set(row.tokenDigest, { ...row });
    return true;
  }

  async findLive(tokenDigest: string, nowMs: number) {
    const row = this.rows.get(tokenDigest);
    if (!row) return null;
    if (row.expiresAtMs <= nowMs) {
      this.rows.delete(tokenDigest);
      return null;
    }
    return { ...row };
  }

  async revoke(accountId: number, nativeSessionId: string) {
    for (const [key, row] of this.rows) {
      if (accountId === row.accountId && nativeSessionId === row.sessionId)
        this.rows.delete(key);
    }
  }
}

interface WebClaims {
  sub?: unknown;
  exp?: unknown;
  sessionVersion?: unknown;
}

const validAccount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const validVersion = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export class LabNativeAccountSessions
  implements NativeAccountIdentity, AccountSessions<NativeCredential>
{
  constructor(
    private readonly jwt: Pick<JwtService, "verifyAsync">,
    private readonly web: ActiveBrowserSessions,
    private readonly native: LabNativeSessionStore,
    private readonly now: () => number = Date.now,
  ) {}

  private async active(principal: Principal): Promise<BrowserSession | null> {
    if (
      !principal ||
      !validAccount(principal.accountId) ||
      !browserIdPattern.test(principal.sessionId)
    )
      return null;
    const row = await this.web.findActive(
      principal.accountId,
      principal.sessionId,
      this.now(),
    );
    if (
      !row ||
      row.accountId !== principal.accountId ||
      row.sessionId !== principal.sessionId ||
      !validVersion(row.sessionVersion) ||
      !Number.isFinite(row.expiresAtMs) ||
      row.expiresAtMs <= this.now()
    )
      return null;
    return row;
  }

  async fromBrowserCookie(cookie: string): Promise<Principal | null> {
    if (
      typeof cookie !== "string" ||
      cookie.length > 4096 ||
      !jwtPattern.test(cookie)
    )
      return null;
    let claims: WebClaims;
    try {
      claims = await this.jwt.verifyAsync<WebClaims>(cookie, {
        algorithms: ["HS256"],
        ignoreExpiration: false,
        clockTimestamp: Math.floor(this.now() / 1000),
      });
    } catch {
      return null; // No token, claims, signature or diagnostic payload in logs.
    }
    const version = claims?.sessionVersion ?? 0;
    if (
      !validAccount(claims?.sub) ||
      !validVersion(version) ||
      typeof claims.exp !== "number" ||
      !Number.isSafeInteger(claims.exp) ||
      claims.exp <= Math.floor(this.now() / 1000)
    )
      return null;
    const principal = { accountId: claims.sub, sessionId: sha256(cookie) };
    const row = await this.active(principal);
    // AuthService.registerSession uses the JWT's exact signed exp.
    if (
      row?.sessionVersion !== version ||
      row.expiresAtMs !== claims.exp * 1000
    )
      return null;
    return principal;
  }

  async issueForActiveBrowserSession(
    principal: Principal,
  ): Promise<NativeCredential | null> {
    const web = await this.active(principal);
    if (!web) return null;
    const issuedAt = this.now();
    const accessToken =
      "gx-lab-native." + randomBytes(32).toString("base64url");
    const row = {
      accountId: web.accountId,
      sessionId: "lab-native:" + randomUUID(),
      browserSessionId: web.sessionId,
      browserVersion: web.sessionVersion,
      tokenDigest: sha256(accessToken),
      expiresAtMs: Math.min(web.expiresAtMs, issuedAt + NATIVE_TTL_MS),
    };
    if (
      row.expiresAtMs - issuedAt < 1000 ||
      !(await this.native.insert(row, issuedAt))
    )
      return null;

    // No cross-store atomicity in this lab. A second read catches revocation
    // during issuance; every bearer use independently rechecks authoritative state.
    try {
      const stillActive = await this.active(principal);
      const expiresInSeconds = Math.floor(
        (row.expiresAtMs - this.now()) / 1000,
      );
      if (
        stillActive?.sessionVersion === row.browserVersion &&
        stillActive.expiresAtMs === web.expiresAtMs &&
        expiresInSeconds > 0
      ) {
        return { accessToken, expiresInSeconds };
      }
    } catch (err) {
      await this.native.revoke(row.accountId, row.sessionId);
      throw err;
    }
    await this.native.revoke(row.accountId, row.sessionId);
    return null;
  }

  async fromNativeBearer(token: string): Promise<Principal | null> {
    if (typeof token !== "string" || !tokenPattern.test(token)) return null;
    const digest = sha256(token);
    const row = await this.native.findLive(digest, this.now());
    if (
      !row ||
      row.tokenDigest !== digest ||
      !nativeIdPattern.test(row.sessionId) ||
      !Number.isFinite(row.expiresAtMs) ||
      row.expiresAtMs <= this.now()
    )
      return null;
    const parent = await this.active({
      accountId: row.accountId,
      sessionId: row.browserSessionId,
    });
    if (
      parent?.sessionVersion !== row.browserVersion ||
      parent.expiresAtMs < row.expiresAtMs
    )
      return null;
    // Recheck native revocation after the await on Account.
    const current = await this.native.findLive(digest, this.now());
    if (
      current?.accountId !== row.accountId ||
      current?.sessionId !== row.sessionId ||
      current?.browserSessionId !== row.browserSessionId ||
      current?.browserVersion !== row.browserVersion ||
      current?.expiresAtMs !== row.expiresAtMs ||
      current?.tokenDigest !== digest ||
      row.expiresAtMs <= this.now()
    )
      return null;
    return { accountId: row.accountId, sessionId: row.sessionId };
  }

  async revokeCurrentNativeSession(principal: Principal): Promise<void> {
    if (
      !principal ||
      !validAccount(principal.accountId) ||
      !nativeIdPattern.test(principal.sessionId)
    )
      return;
    await this.native.revoke(principal.accountId, principal.sessionId);
  }
}
