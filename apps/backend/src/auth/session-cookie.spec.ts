import {
  clearedSessionCookie,
  handshakeToken,
  isSessionMarker,
  requestToken,
  sessionCookie,
  sessionMarker,
} from "./session-cookie";

const jwt = (exp: number) =>
  `h.${Buffer.from(JSON.stringify({ sub: 7, exp })).toString("base64url")}.s`;

describe("session cookie", () => {
  it("stores the JWT httpOnly with its remaining lifetime", () => {
    const cookie = sessionCookie(jwt(Math.floor(Date.now() / 1000) + 3600));
    expect(cookie).toMatch(/^gx_session=h\./);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(Number(/Max-Age=(\d+)/.exec(cookie)?.[1])).toBeGreaterThan(3500);
    expect(clearedSessionCookie()).toContain("Max-Age=0");
  });

  it("gives the browser a marker that holds only the user id", () => {
    const marker = sessionMarker(7);
    expect(isSessionMarker(marker)).toBe(true);
    expect(
      JSON.parse(Buffer.from(marker.split(".")[1], "base64url").toString()),
    ).toEqual({ sub: 7 });
  });

  it("swaps a marker for the cookie and keeps real bearer tokens", () => {
    const headers = {
      authorization: `Bearer ${sessionMarker(7)}`,
      cookie: "a=1; gx_session=real.jwt.value",
    };
    expect(requestToken({ method: "GET", headers })).toBe("real.jwt.value");
    expect(
      requestToken({
        method: "GET",
        headers: { ...headers, authorization: "Bearer other.jwt.token" },
      }),
    ).toBe("other.jwt.token");
    expect(
      requestToken({ method: "GET", headers: { cookie: headers.cookie } }),
    ).toBe("real.jwt.value");
  });

  it("refuses the cookie for a state-changing request from another site", () => {
    const cookie = "gx_session=real.jwt.value";
    expect(
      requestToken({
        method: "POST",
        headers: { cookie, origin: "https://evil.example", host: "genyxo.com" },
      }),
    ).toBeNull();
    expect(
      requestToken({
        method: "POST",
        headers: { cookie, origin: "https://genyxo.com", host: "api.internal" },
      }),
    ).toBe("real.jwt.value");
    expect(
      requestToken({
        method: "POST",
        headers: {
          cookie,
          origin: "http://localhost:3006",
          "x-forwarded-host": "localhost:3006",
        },
      }),
    ).toBe("real.jwt.value");
    expect(
      handshakeToken({
        auth: { token: sessionMarker(7) },
        headers: { cookie, origin: "https://evil.example", host: "genyxo.com" },
      }),
    ).toBeNull();
  });
});
