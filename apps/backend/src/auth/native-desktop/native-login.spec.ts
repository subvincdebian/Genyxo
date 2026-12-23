import { createHash, randomBytes } from "node:crypto";
import { CODE_TTL_MS, DESKTOP_CLIENT_ID, NativeLogin } from "./native-login";
import type {
  AccountSessions,
  AuthorizeInput,
  CodeStore,
  Principal,
} from "./native-login";

class TestStore implements CodeStore {
  now = 0;
  rows = new Map<string, { raw: string; until: number }>();
  async create(key: string, raw: string, ttl: number) {
    if (this.rows.has(key)) return false;
    this.rows.set(key, { raw, until: this.now + ttl });
    return true;
  }
  async readLive(key: string) {
    const row = this.rows.get(key);
    return row && row.until > this.now ? row.raw : null;
  }
  async deleteIfLiveAndEqual(key: string, expected: string) {
    const row = this.rows.get(key);
    return (
      !!row &&
      row.raw === expected &&
      row.until > this.now &&
      this.rows.delete(key)
    );
  }
}

const owner = { accountId: 1, sessionId: "test-browser-a" };
const other = { accountId: 2, sessionId: "test-browser-b" };
// Public interoperability vector: RFC 7636 Appendix B. Not a credential.
const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const redirectUri = "http://127.0.0.1:54321/oauth/native/callback";
const fresh = () => randomBytes(32).toString("base64url");
const sha = (s: string) => createHash("sha256").update(s).digest("base64url");

function setup() {
  const store = new TestStore();
  const browsers = new Map([
    [owner.sessionId, owner.accountId],
    [other.sessionId, other.accountId],
  ]);
  const native = new Map<string, number>();
  const sessions: AccountSessions<Principal> = {
    async issueForActiveBrowserSession(p) {
      if (browsers.get(p.sessionId) !== p.accountId) return null;
      const sessionId = fresh();
      native.set(sessionId, p.accountId);
      return { accountId: p.accountId, sessionId };
    },
    async revokeCurrentNativeSession(p) {
      if (native.get(p.sessionId) === p.accountId) native.delete(p.sessionId);
    },
  };
  const login = new NativeLogin(store, sessions);
  const input: AuthorizeInput = {
    clientId: DESKTOP_CLIENT_ID,
    redirectUri,
    state: fresh(),
    codeChallenge: challenge,
    codeChallengeMethod: "S256",
  };
  const begin = async (p = owner) => {
    const cb = await login.authorize(input, p);
    return {
      clientId: input.clientId,
      redirectUri: cb.redirectUri,
      state: cb.fields.state,
      code: cb.fields.code,
      codeVerifier: verifier,
    };
  };
  return { store, browsers, native, login, input, begin };
}

describe("native login contract (not a registered HTTP route)", () => {
  it("returns fields only to the registered callback; storage holds neither code, state, verifier nor credential", async () => {
    const { login, store, input } = setup();
    const cb = await login.authorize(input, owner);
    expect(cb.redirectUri).toBe(redirectUri);
    expect(Object.keys(cb.fields).sort()).toEqual(["code", "state"]);
    expect(cb.fields.state).toBe(input.state);
    const record = JSON.stringify([...store.rows]);
    for (const value of [cb.fields.code, cb.fields.state, verifier])
      expect(record).not.toContain(value);
    expect(store.rows.get(sha(cb.fields.code))?.until).toBe(CODE_TTL_MS);
  });

  it.each([
    { clientId: "web" },
    { codeChallengeMethod: "plain" },
    { codeChallenge: "bad" },
    { state: "" },
    { redirectUri: "http://localhost:54321/oauth/native/callback" },
    { redirectUri: redirectUri + "?after=ignored" },
    { redirectUri: "http://127.0.0.1:65536/oauth/native/callback" },
  ])("declines an unregistered or malformed authorization", async (patch) => {
    const { login, input, store } = setup();
    await expect(
      login.authorize({ ...input, ...patch }, owner),
    ).rejects.toThrow("invalid_request");
    expect(store.rows.size).toBe(0);
  });

  it("requires matching state, S256 verifier, client and exact redirect; issues once", async () => {
    const { login, begin, native } = setup();
    const good = await begin();
    for (const patch of [
      { state: fresh() },
      { codeVerifier: fresh() },
      { codeVerifier: "x" },
      { clientId: "web" },
      { redirectUri: redirectUri.replace("54321", "54322") },
    ]) {
      await expect(login.exchange({ ...good, ...patch })).rejects.toThrow(
        "invalid_grant",
      );
    }
    expect(native.size).toBe(0);
    const results = await Promise.allSettled([
      login.exchange(good),
      login.exchange(good),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(native.size).toBe(1);
    await expect(login.exchange(good)).rejects.toThrow("invalid_grant");
  });

  it("expires at the boundary; loss of the approving session also denies exchange", async () => {
    const { store, browsers, login, begin, native } = setup();
    const expired = await begin();
    store.now = CODE_TTL_MS;
    await expect(login.exchange(expired)).rejects.toThrow("invalid_grant");
    const current = await begin();
    browsers.delete(owner.sessionId);
    await expect(login.exchange(current)).rejects.toThrow("invalid_grant");
    browsers.set(owner.sessionId, owner.accountId);
    await expect(login.exchange(current)).rejects.toThrow("invalid_grant");
    expect(native.size).toBe(0);
  });

  it("keeps two browser approvals separate and never selects account from exchange DTO", async () => {
    const { login, begin, input, native } = setup();
    const a = await begin();
    const bVerifier = fresh();
    const b = await login.authorize(
      { ...input, state: fresh(), codeChallenge: sha(bVerifier) },
      other,
    );
    await expect(login.exchange({ ...a, ...b.fields })).rejects.toThrow(
      "invalid_grant",
    );
    const untrusted = {
      ...a,
      accountId: other.accountId,
      sessionId: other.sessionId,
    };
    const first = await login.exchange(untrusted);
    const second = await login.exchange({
      ...a,
      ...b.fields,
      codeVerifier: bVerifier,
    });
    expect([first.accountId, second.accountId]).toEqual([
      owner.accountId,
      other.accountId,
    ]);
    await login.revoke(first);
    expect(native.has(first.sessionId)).toBe(false);
    expect(native.has(second.sessionId)).toBe(true);
  });

  it("allows only the approving browser to withdraw its still-unused code", async () => {
    const { login, begin } = setup();
    const keep = await begin();
    await login.cancel(keep.code, other);
    await login.cancel(keep.code, { ...owner, sessionId: "another-browser" });
    await expect(login.exchange(keep)).resolves.toMatchObject({
      accountId: owner.accountId,
    });
    const drop = await begin();
    await login.cancel(drop.code, owner);
    await expect(login.exchange(drop)).rejects.toThrow("invalid_grant");
  });

  it("does not issue from a stale read when TTL elapses before compare-and-delete", async () => {
    const { login, begin, store, native } = setup();
    const req = await begin();
    const read = store.readLive.bind(store);
    jest.spyOn(store, "readLive").mockImplementationOnce(async (k) => {
      const value = await read(k);
      store.now += CODE_TTL_MS;
      return value;
    });
    await expect(login.exchange(req)).rejects.toThrow("invalid_grant");
    expect(native.size).toBe(0);
  });

  it("does not issue if the shared store fails", async () => {
    const { login, begin, store, native } = setup();
    const req = await begin();
    jest
      .spyOn(store, "deleteIfLiveAndEqual")
      .mockRejectedValueOnce(new Error("store unavailable"));
    await expect(login.exchange(req)).rejects.toThrow("store unavailable");
    expect(native.size).toBe(0);
  });
});
