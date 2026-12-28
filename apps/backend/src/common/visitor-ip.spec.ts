import { useVisitorIp, visitorIp } from "./visitor-ip";
import { visitorProof } from "../../../web/src/fsd/shared/server/visitor-proof";

describe("the visitor's address", () => {
  const key = Buffer.alloc(32, 7).toString("base64url");
  const env = { ...process.env };
  beforeEach(() => {
    process.env.VERCEL = "1";
    process.env.GENYXO_NATIVE_BFF_KEY = key;
  });
  afterEach(() => {
    process.env = { ...env };
  });
  const proof = (ip: string, now?: number) =>
    visitorProof(new Headers({ "x-vercel-forwarded-for": ip }), now);

  it("reaches the server signed, and nothing else is believed", () => {
    expect(visitorIp(proof("203.0.113.9"))).toBe("203.0.113.9");
    expect(visitorIp(proof("2001:db8::1"))).toBe("2001:db8::1");
    expect(proof("not-an-ip")).toBeNull();
    expect(visitorIp("203.0.113.9")).toBeNull();
    const signed = proof("203.0.113.9")!;
    const [version, time, , signature] = signed.split(".");
    const other = Buffer.from("198.51.100.1").toString("base64url");
    expect(visitorIp([version, time, other, signature].join("."))).toBeNull();
    expect(visitorIp(proof("203.0.113.9", Date.now() - 120_000))).toBeNull();
    expect(
      visitorIp(signed, Buffer.alloc(32, 8).toString("base64url")),
    ).toBeNull();
  });

  it("replaces the site's own address on the request", () => {
    const request = {
      headers: { "x-genyxo-visitor": proof("203.0.113.9") },
      ip: "10.0.0.1",
    };
    useVisitorIp(request);
    expect(request.ip).toBe("203.0.113.9");
    const plain = { headers: { "x-genyxo-visitor": "x" }, ip: "10.0.0.1" };
    useVisitorIp(plain);
    expect(plain.ip).toBe("10.0.0.1");
  });
});
