import { createHash, randomBytes } from "node:crypto";
import {
  NativeLogin,
  PERSONAL_HISTORY_GRANT,
  type CodeStore,
  type AccountReadGrant,
} from "./native-login";
import { RealNativeAccountSessions } from "./real-native-account-sessions";
import {
  personalHistoryDriver,
  personalHistoryEnabled,
} from "./native-personal-history-gate";

const nonce = () => randomBytes(32).toString("base64url");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
function store(): CodeStore {
  const rows = new Map<string, string>();
  return {
    async create(key, raw) {
      if (rows.has(key)) return false;
      rows.set(key, raw);
      return true;
    },
    async readLive(key) {
      return rows.get(key) ?? null;
    },
    async deleteIfLiveAndEqual(key, raw) {
      return rows.get(key) === raw && rows.delete(key);
    },
  };
}
describe("personal history consent grant remains tied to the approving native session", () => {
  it("uses the actual configured dialect; only explicitly isolated PostgreSQL test infra passes the Account gate", () => {
    const env = {
      NODE_ENV: "test",
      GENYXO_REAL_NATIVE_ACCOUNT: "1",
      GENYXO_REAL_NATIVE_ACCOUNT_INGRESS: "verified-canonical-site-bff",
      FRONTEND_URL: "https://genyxo.com",
      JWT_SECRET: nonce(),
      GENYXO_NATIVE_BFF_KEY: nonce(),
      GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL: nonce(),
      GENYXO_NATIVE_CONVERSATION_DETAIL: "1",
      DB_TYPE: "postgres",
      PGHOST: "postgres",
      PGDATABASE: "genyxo_native_history_lab",
      PGUSER: "genyxo_history_app",
      REDISHOST: "redis",
    };
    expect(
      personalHistoryDriver({
        DB_TYPE: "mysql",
        DATABASE_URL: "postgresql://unused",
      }),
    ).toBeNull();
    expect(
      personalHistoryDriver({
        DB_TYPE: "postgres",
        DATABASE_URL: "mysql://unused",
      }),
    ).toBeNull();
    expect(personalHistoryDriver({ DATABASE_URL: "postgresql://unused" })).toBe(
      "postgres",
    );
    expect(personalHistoryEnabled(env)).toBe(true);
    for (const patch of [
      { PGHOST: "other" },
      { PGUSER: "other" },
      { PGDATABASE: "other" },
      { REDISHOST: "other" },
      { DB_TYPE: "mysql" },
      { DATABASE_URL: "postgres://unused" },
      { VERCEL: "1" },
      { GENYXO_NATIVE_CONVERSATION_DETAIL: "0" },
    ])
      expect(personalHistoryEnabled({ ...env, ...patch })).toBe(false);
  });
  it("legacy authorization, fresh scoped approval and parent/native revocation do not share rights", async () => {
    const now = Date.now();
    const parent = { accountId: 17, sessionId: hash(nonce()) };
    const current = { ...parent, sessionVersion: 2, expiresAtMs: now + 80_000 };
    let live = true;
    const identity = new RealNativeAccountSessions(
      { verifyAsync: jest.fn() },
      {
        findActive: async (id, sid) =>
          live && id === current.accountId && sid === current.sessionId
            ? current
            : null,
        findVersion: async () => current.sessionVersion,
      },
      store(),
      "https://genyxo.com",
      () => now,
    );
    const login = new NativeLogin(store(), identity);
    async function issue(grant?: AccountReadGrant) {
      const verifier = nonce();
      const request = {
        clientId: "genyxo-desktop",
        redirectUri: "http://127.0.0.1:51443/oauth/native/callback",
        state: nonce(),
        codeChallenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
        codeChallengeMethod: "S256",
      };
      const { fields } = await login.authorize(request, parent, grant);
      const result = await login.exchange({
        clientId: request.clientId,
        redirectUri: request.redirectUri,
        ...fields,
        codeVerifier: verifier,
      });
      const p = await identity.fromNativeBearer(result.accessToken);
      if (!p) throw Error("fixture session not issued");
      return p;
    }
    const legacy = await issue(),
      allowed = await issue(PERSONAL_HISTORY_GRANT);
    expect(await identity.readEffectiveScope(legacy)).toBeNull();
    expect(
      await identity.readEffectiveScope({ ...allowed, accountId: 18 }),
    ).toBeNull();
    expect(await identity.readEffectiveScope(parent)).toBeNull();
    expect(await identity.readEffectiveScope(allowed)).toEqual({
      ...allowed,
      scope: { kind: "personal", projectId: null },
    });
    await identity.revokeCurrentNativeSession(allowed);
    expect(await identity.readEffectiveScope(allowed)).toBeNull();
    const second = await issue(PERSONAL_HISTORY_GRANT);
    live = false;
    expect(await identity.readEffectiveScope(second)).toBeNull();
  });
});
