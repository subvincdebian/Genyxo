import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const DESKTOP_CLIENT_ID = "genyxo-desktop";
export const CODE_TTL_MS = 60_000;
/** Server-issued, explicitly consented permissions. Never accept one as client input. */
export const PERSONAL_HISTORY_GRANT = "personal.history.read.v1";
export const PROFILE_GRANT = "personal.profile.read.v1";
export const USAGE_GRANT = "personal.profile-usage.read.v1";
export const HISTORY_PROFILE_GRANT = "personal.history-profile.read.v1";
export const HISTORY_USAGE_GRANT = "personal.history-profile-usage.read.v1";
export const NATIVE_DISPLAY_NAME_GRANT = "personal.profile.name.write.v1";
export const WORKSPACE_GRANT = "personal.workspace.full.v1";
export type NativeAccountGrant =
  | typeof WORKSPACE_GRANT
  | typeof NATIVE_DISPLAY_NAME_GRANT
  | typeof PERSONAL_HISTORY_GRANT
  | typeof PROFILE_GRANT
  | typeof USAGE_GRANT
  | typeof HISTORY_PROFILE_GRANT
  | typeof HISTORY_USAGE_GRANT;
export type AccountReadGrant = Exclude<
  NativeAccountGrant,
  typeof NATIVE_DISPLAY_NAME_GRANT
>;
export function knownNativeAccountGrant(
  grant: unknown,
): grant is NativeAccountGrant {
  return (
    grant === WORKSPACE_GRANT ||
    grant === NATIVE_DISPLAY_NAME_GRANT ||
    grant === PERSONAL_HISTORY_GRANT ||
    grant === PROFILE_GRANT ||
    grant === USAGE_GRANT ||
    grant === HISTORY_PROFILE_GRANT ||
    grant === HISTORY_USAGE_GRANT
  );
}
export function allowsAccountRead(
  grant: NativeAccountGrant | undefined,
  kind: "history" | "profile" | "usage",
) {
  if (grant === WORKSPACE_GRANT) return true;
  switch (kind) {
    case "history":
      return (
        grant === PERSONAL_HISTORY_GRANT ||
        grant === HISTORY_PROFILE_GRANT ||
        grant === HISTORY_USAGE_GRANT
      );
    case "profile":
      return (
        grant === NATIVE_DISPLAY_NAME_GRANT ||
        grant === PROFILE_GRANT ||
        grant === USAGE_GRANT ||
        grant === HISTORY_PROFILE_GRANT ||
        grant === HISTORY_USAGE_GRANT
      );
    case "usage":
      return grant === USAGE_GRANT || grant === HISTORY_USAGE_GRANT;
  }
}

export interface Principal {
  readonly accountId: number;
  readonly sessionId: string;
}

// Only the Account session adapter supplies principals. No account or session
// ID in an OAuth request body is trusted. This is not a Gateway API key.
export interface AccountSessions<Credential> {
  /** Re-check both ownership and revocation of the approving web session when minting.
   * Register a NEW native session; never reuse a browser JWT. Fail closed if not active. */
  issueForActiveBrowserSession(
    principal: Principal,
    grant?: NativeAccountGrant,
  ): Promise<Credential | null>;
  /** Revoke only this authenticated native session using Account's existing mechanism. */
  revokeCurrentNativeSession(principal: Principal): Promise<void>;
}

export interface AuthorizeInput {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
}

export interface ExchangeInput {
  clientId: string;
  redirectUri: string;
  state: string;
  code: string;
  codeVerifier: string;
}

export interface CodeStore {
  create(key: string, value: string, ttlMs: number): Promise<boolean>;
  readLive(key: string): Promise<string | null>;
  /** Must atomically delete only when still present, unexpired and unchanged. */
  deleteIfLiveAndEqual(key: string, expected: string): Promise<boolean>;
}

export class NativeGrantError extends Error {
  constructor(readonly reason: "invalid_request" | "invalid_grant") {
    super(reason);
  }
}

interface Grant {
  owner: Principal;
  grant?: NativeAccountGrant;
  redirectUri: string;
  stateDigest: string;
  codeChallenge: string;
}

const digest = (s: string) =>
  createHash("sha256").update(s, "ascii").digest("base64url");
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
const verifierPattern = /^[a-zA-Z0-9._~-]{43,128}$/;
const same = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(a, "ascii"), Buffer.from(b, "ascii"));
const invalid = () => new NativeGrantError("invalid_grant");

function registered(clientId: string, redirectUri: string): boolean {
  if (clientId !== DESKTOP_CLIENT_ID || typeof redirectUri !== "string")
    return false;
  // Bind the exact listener Rust already opened; no normalization or host aliases.
  const match =
    /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/oauth\/native\/callback$/.exec(
      redirectUri,
    );
  return !!match && Number(match[1]) >= 1024 && Number(match[1]) <= 65535;
}

function validOwner(p: Principal): boolean {
  return (
    !!p &&
    Number.isSafeInteger(p.accountId) &&
    p.accountId > 0 &&
    typeof p.sessionId === "string" &&
    p.sessionId.length > 0 &&
    p.sessionId.length <= 256
  );
}

function token(v: unknown): v is string {
  return typeof v === "string" && tokenPattern.test(v);
}

export function validNativeAuthorization(input: AuthorizeInput): boolean {
  return (
    registered(input.clientId, input.redirectUri) &&
    token(input.state) &&
    input.codeChallengeMethod === "S256" &&
    token(input.codeChallenge)
  );
}

export class NativeLogin<Credential> {
  constructor(
    private readonly codes: CodeStore,
    private readonly sessions: AccountSessions<Credential>,
  ) {}

  async authorize(
    input: AuthorizeInput,
    approvingBrowser: Principal,
    grant?: NativeAccountGrant,
  ) {
    if (
      !validOwner(approvingBrowser) ||
      !validNativeAuthorization(input) ||
      (grant !== undefined && !knownNativeAccountGrant(grant))
    ) {
      throw new NativeGrantError("invalid_request");
    }
    const code = randomBytes(32).toString("base64url");
    const row: Grant = {
      owner: {
        accountId: approvingBrowser.accountId,
        sessionId: approvingBrowser.sessionId,
      },
      redirectUri: input.redirectUri,
      stateDigest: digest(input.state),
      codeChallenge: input.codeChallenge,
      ...(grant ? { grant } : {}),
    };
    if (
      !(await this.codes.create(digest(code), JSON.stringify(row), CODE_TTL_MS))
    ) {
      // Collision or an unavailable store is never replaced with a local grant.
      throw new Error("native_grant_not_saved");
    }
    // These are form_post BODY fields for the loopback listener, not URL params.
    return {
      redirectUri: input.redirectUri,
      fields: { code, state: input.state },
    };
  }

  async exchange(input: ExchangeInput): Promise<Credential> {
    if (
      !registered(input.clientId, input.redirectUri) ||
      !token(input.code) ||
      !token(input.state) ||
      typeof input.codeVerifier !== "string" ||
      !verifierPattern.test(input.codeVerifier)
    )
      throw invalid();

    const key = digest(input.code);
    const raw = await this.codes.readLive(key);
    if (raw === null) throw invalid();
    const row = JSON.parse(raw) as Grant;
    if (
      row.redirectUri !== input.redirectUri ||
      !validOwner(row.owner) ||
      (row.grant !== undefined && !knownNativeAccountGrant(row.grant)) ||
      !token(row.stateDigest) ||
      !token(row.codeChallenge) ||
      !same(row.stateDigest, digest(input.state)) ||
      !same(row.codeChallenge, digest(input.codeVerifier)) ||
      !(await this.codes.deleteIfLiveAndEqual(key, raw))
    )
      throw invalid();

    const result = await this.sessions.issueForActiveBrowserSession(
      row.owner,
      row.grant,
    );
    if (result === null) throw invalid();
    return result;
  }

  /** Browser-side withdrawal, authenticated under the original approving session. */
  async cancel(code: string, approvingBrowser: Principal): Promise<void> {
    if (!token(code) || !validOwner(approvingBrowser)) return;
    const key = digest(code);
    const raw = await this.codes.readLive(key);
    if (raw === null) return;
    const row = JSON.parse(raw) as Grant;
    if (
      row.owner.accountId === approvingBrowser.accountId &&
      row.owner.sessionId === approvingBrowser.sessionId
    ) {
      await this.codes.deleteIfLiveAndEqual(key, raw);
    }
  }

  revoke(nativePrincipal: Principal): Promise<void> {
    if (!validOwner(nativePrincipal)) throw invalid();
    return this.sessions.revokeCurrentNativeSession(nativePrincipal);
  }
}
