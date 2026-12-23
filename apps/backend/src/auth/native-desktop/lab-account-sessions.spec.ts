import { createHash, randomBytes } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import { AuthSession } from "../../users/auth-session.entity";
import {
  EphemeralLabNativeSessions,
  LabNativeAccountSessions,
  PrimaryAccountBrowserSessions,
  type ActiveBrowserSessions,
} from "./lab-account-sessions";

const secret = () => randomBytes(32).toString("base64url");
const time0 = 1_800_000_000_000;
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

function fixture() {
  const jwt = new JwtService({ secret: secret() });
  const state = { now: time0 };
  const byId = new Map<
    string,
    {
      accountId: number;
      sessionId: string;
      expiresAtMs: number;
      sessionVersion: number;
    }
  >();
  function browser(accountId = 10, version = 2, seconds = 600) {
    const exp = Math.floor(state.now / 1000) + seconds;
    const cookie = jwt.sign(
      {
        sub: accountId,
        sessionVersion: version,
        exp,
        iat: Math.floor(state.now / 1000),
        jti: secret(),
      },
      { algorithm: "HS256" },
    );
    const principal = { accountId, sessionId: digest(cookie) };
    byId.set(principal.sessionId, {
      ...principal,
      sessionVersion: version,
      expiresAtMs: exp * 1000,
    });
    return { cookie, principal, exp };
  }
  const web = {
    findActive: jest.fn(
      async (accountId: number, sessionId: string, nowMs: number) => {
        const row = byId.get(sessionId);
        return row?.accountId === accountId && row.expiresAtMs > nowMs
          ? { ...row }
          : null;
      },
    ),
  } satisfies ActiveBrowserSessions;
  const native = new EphemeralLabNativeSessions();
  const identity = new LabNativeAccountSessions(
    jwt,
    web,
    native,
    () => state.now,
  );
  return { jwt, byId, browser, web, native, identity, state };
}

describe("unregistered verified Account lab adapter", () => {
  it("verifies a signed, exact active cookie; requires account, version and accepted expiry", async () => {
    const f = fixture();
    const a = f.browser();
    const b = f.browser(11);
    expect(await f.identity.fromBrowserCookie(a.cookie)).toEqual(a.principal);
    expect(await f.identity.fromBrowserCookie(b.cookie)).toEqual(b.principal);
    const anotherSigner = new JwtService({ secret: secret() });
    const foreign = anotherSigner.sign(
      { sub: 10, sessionVersion: 2, exp: a.exp },
      { algorithm: "HS256" },
    );
    expect(await f.identity.fromBrowserCookie(foreign)).toBeNull();
    const noExpiry = f.jwt.sign(
      { sub: 10, sessionVersion: 2 },
      { algorithm: "HS256" },
    );
    expect(await f.identity.fromBrowserCookie(noExpiry)).toBeNull();
    const validRow = f.byId.get(a.principal.sessionId)!;
    f.byId.set(a.principal.sessionId, {
      ...validRow,
      expiresAtMs: validRow.expiresAtMs - 1000,
    });
    expect(await f.identity.fromBrowserCookie(a.cookie)).toBeNull();
    f.byId.set(a.principal.sessionId, { ...validRow, sessionVersion: 3 });
    expect(await f.identity.fromBrowserCookie(a.cookie)).toBeNull();
    f.byId.set(a.principal.sessionId, { ...validRow, accountId: 11 });
    expect(await f.identity.fromBrowserCookie(a.cookie)).toBeNull();
  });

  it("issues a separate short lab bearer whose store receives only its digest; revoke targets this account and session", async () => {
    const f = fixture();
    const a = f.browser();
    const s = jest.spyOn(f.native, "insert");
    expect(await f.identity.fromNativeBearer(a.cookie)).toBeNull();
    const minted = await f.identity.issueForActiveBrowserSession(a.principal);
    if (!minted) throw new Error("no synthetic native credential");
    expect(minted.expiresInSeconds).toBe(300);
    expect(minted.accessToken).not.toBe(a.cookie);
    expect(await f.identity.fromBrowserCookie(minted.accessToken)).toBeNull();
    await expect(
      f.jwt.verifyAsync(minted.accessToken, { algorithms: ["HS256"] }),
    ).rejects.toThrow();
    const [record] = s.mock.calls[0];
    expect(JSON.stringify(record)).not.toContain(minted.accessToken);
    expect(record.tokenDigest).toBe(digest(minted.accessToken));
    const p = await f.identity.fromNativeBearer(minted.accessToken);
    if (!p) throw new Error("synthetic native session not verified");
    expect(p.accountId).toBe(a.principal.accountId);
    expect(p.sessionId).not.toBe(a.principal.sessionId);
    const minted2 = await f.identity.issueForActiveBrowserSession(a.principal);
    if (!minted2) throw new Error("no second synthetic session");
    await f.identity.revokeCurrentNativeSession({ ...p, accountId: 11 });
    expect(await f.identity.fromNativeBearer(minted.accessToken)).toEqual(p);
    await f.identity.revokeCurrentNativeSession(p);
    expect(await f.identity.fromNativeBearer(minted.accessToken)).toBeNull();
    expect(
      await f.identity.fromNativeBearer(minted2.accessToken),
    ).not.toBeNull();
    expect(await f.identity.fromBrowserCookie(a.cookie)).toEqual(a.principal);
  });

  it("uses exact expiry, caps lifetime by browser session, and does not issue for mixed owner/session", async () => {
    const f = fixture();
    const a = f.browser(10, 2, 20);
    expect(
      await f.identity.issueForActiveBrowserSession({
        ...a.principal,
        accountId: 11,
      }),
    ).toBeNull();
    const token = await f.identity.issueForActiveBrowserSession(a.principal);
    if (!token) throw new Error("no synthetic native credential");
    expect(token.expiresInSeconds).toBe(20);
    f.state.now += 19_999;
    expect(await f.identity.fromNativeBearer(token.accessToken)).not.toBeNull();
    f.state.now++;
    expect(await f.identity.fromNativeBearer(token.accessToken)).toBeNull();
    expect(await f.identity.fromBrowserCookie(a.cookie)).toBeNull();
    expect(
      await f.identity.issueForActiveBrowserSession(a.principal),
    ).toBeNull();
  });

  it("rechecks web logout and version changes on every native use", async () => {
    const f = fixture();
    const a = f.browser(),
      b = f.browser(11);
    const one = await f.identity.issueForActiveBrowserSession(a.principal);
    const two = await f.identity.issueForActiveBrowserSession(b.principal);
    if (!one || !two) throw new Error("no synthetic native credentials");
    const firstRow = f.byId.get(a.principal.sessionId)!;
    f.byId.delete(a.principal.sessionId);
    expect(await f.identity.fromNativeBearer(one.accessToken)).toBeNull();
    expect(
      await f.identity.issueForActiveBrowserSession(a.principal),
    ).toBeNull();
    expect(await f.identity.fromNativeBearer(two.accessToken)).not.toBeNull();
    f.byId.set(a.principal.sessionId, {
      ...firstRow,
      sessionVersion: firstRow.sessionVersion + 1,
    });
    expect(await f.identity.fromNativeBearer(one.accessToken)).toBeNull();
    expect(await f.identity.fromBrowserCookie(a.cookie)).toBeNull();
  });

  it("fails closed if authority changes while issuing and deletes staged credential on an outage", async () => {
    const f = fixture();
    const a = f.browser();
    const remember = f.byId.get(a.principal.sessionId)!;
    const s = jest.spyOn(f.native, "insert");
    f.web.findActive.mockImplementationOnce(async () => {
      f.byId.delete(a.principal.sessionId);
      return remember;
    });
    expect(
      await f.identity.issueForActiveBrowserSession(a.principal),
    ).toBeNull();
    expect(
      await f.native.findLive(s.mock.calls[0][0].tokenDigest, f.state.now),
    ).toBeNull();

    f.web.findActive
      .mockResolvedValueOnce(remember)
      .mockRejectedValueOnce(new Error("fixture authority outage"));
    await expect(
      f.identity.issueForActiveBrowserSession(a.principal),
    ).rejects.toThrow("fixture authority outage");
    expect(
      await f.native.findLive(s.mock.calls[1][0].tokenDigest, f.state.now),
    ).toBeNull();
  });

  it("evaluates the native revocation again after checking parent session", async () => {
    const f = fixture();
    const a = f.browser();
    const token = await f.identity.issueForActiveBrowserSession(a.principal);
    if (!token) throw new Error("no synthetic native credential");
    const p = await f.identity.fromNativeBearer(token.accessToken);
    if (!p) throw new Error("no synthetic session");
    f.web.findActive.mockImplementationOnce(async () => {
      await f.identity.revokeCurrentNativeSession(p);
      return f.byId.get(a.principal.sessionId) ?? null;
    });
    expect(await f.identity.fromNativeBearer(token.accessToken)).toBeNull();
  });
});

describe("existing AuthSession primary read seam", () => {
  const sessionId = "a".repeat(64);
  const row = {
    id: sessionId,
    userId: 10,
    sessionVersion: 2,
    revokedAt: null,
    expiresAt: new Date(time0 + 3000),
    user: { id: 10, sessionVersion: 2 },
  };

  it("filters owner and version on master and fails closed on malformed, deleted, or revoked state", async () => {
    const findOne = jest
      .fn()
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({ ...row, userId: 11 })
      .mockResolvedValueOnce({ ...row, user: { id: 10, sessionVersion: 3 } })
      .mockResolvedValueOnce({ ...row, revokedAt: new Date(time0) })
      .mockResolvedValueOnce({ ...row, expiresAt: new Date(time0) })
      .mockResolvedValueOnce({ ...row, expiresAt: new Date(NaN) })
      .mockResolvedValueOnce(null);
    const connect = jest.fn(),
      release = jest.fn();
    const createQueryRunner = jest
      .fn()
      .mockReturnValue({ connect, release, manager: { findOne } });
    const adapter = new PrimaryAccountBrowserSessions({ createQueryRunner });
    expect(await adapter.findActive(10, sessionId, time0)).toEqual({
      accountId: 10,
      sessionId,
      sessionVersion: 2,
      expiresAtMs: time0 + 3000,
    });
    for (let i = 0; i < 6; i++)
      expect(await adapter.findActive(10, sessionId, time0)).toBeNull();
    expect(createQueryRunner).toHaveBeenCalledWith("master");
    expect(findOne).toHaveBeenCalledWith(
      AuthSession,
      expect.objectContaining({
        where: { id: sessionId, userId: 10 },
        relations: { user: true },
        relationLoadStrategy: "join",
      }),
    );
    expect(release).toHaveBeenCalledTimes(7);
  });

  it("reads the current account version from the master and rejects a foreign row", async () => {
    const findOne = jest
      .fn()
      .mockResolvedValueOnce({ id: 10, sessionVersion: 4 })
      .mockResolvedValueOnce({ id: 11, sessionVersion: 4 })
      .mockResolvedValueOnce(null);
    const release = jest.fn();
    const createQueryRunner = jest
      .fn()
      .mockReturnValue({ connect: jest.fn(), release, manager: { findOne } });
    const adapter = new PrimaryAccountBrowserSessions({ createQueryRunner });
    expect(await adapter.findVersion(10)).toBe(4);
    expect(await adapter.findVersion(10)).toBeNull();
    expect(await adapter.findVersion(10)).toBeNull();
    expect(createQueryRunner).toHaveBeenCalledWith("master");
    expect(release).toHaveBeenCalledTimes(3);
  });

  it("releases the master query runner even when connecting or reading fails", async () => {
    const release = jest.fn();
    const createQueryRunner = jest.fn().mockReturnValue({
      connect: jest
        .fn()
        .mockRejectedValueOnce(new Error("connect unavailable")),
      release,
      manager: {
        findOne: jest.fn().mockRejectedValue(new Error("read unavailable")),
      },
    });
    const adapter = new PrimaryAccountBrowserSessions({ createQueryRunner });
    await expect(adapter.findActive(10, sessionId, time0)).rejects.toThrow(
      "connect unavailable",
    );
    await expect(adapter.findActive(10, sessionId, time0)).rejects.toThrow(
      "read unavailable",
    );
    expect(release).toHaveBeenCalledTimes(2);
  });
});
