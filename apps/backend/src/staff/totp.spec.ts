import {
  inGroups,
  matchingStep,
  newRecoveryCode,
  plainRecoveryCode,
  toBase32,
  totpCode,
  totpStep,
  totpUri,
} from "./totp";

const seed = (length: number) =>
  Buffer.from("1234567890".repeat(7).slice(0, length));

describe("TOTP", () => {
  it.each([
    [59, "94287082", "46119246", "90693936"],
    [1111111109, "07081804", "68084774", "25091201"],
    [1111111111, "14050471", "67062674", "99943326"],
    [1234567890, "89005924", "91819424", "93441116"],
    [2000000000, "69279037", "90698825", "38618901"],
    [20000000000, "65353130", "77737706", "47863826"],
  ])("gives the RFC 6238 codes at %i s", (seconds, sha1, sha256, sha512) => {
    const step = totpStep(seconds * 1000);
    expect(totpCode(seed(20), step, 8, "sha1")).toBe(sha1);
    expect(totpCode(seed(32), step, 8, "sha256")).toBe(sha256);
    expect(totpCode(seed(64), step, 8, "sha512")).toBe(sha512);
  });

  it("accepts one step on each side and nothing further", () => {
    const now = 1_800_000_015_000;
    const step = totpStep(now);
    const at = (shift: number) =>
      matchingStep(seed(20), totpCode(seed(20), step + shift), now);
    expect([-2, -1, 0, 1, 2].map(at)).toEqual([
      null,
      step - 1,
      step,
      step + 1,
      null,
    ]);
    expect(matchingStep(seed(20), "12345", now)).toBeNull();
    expect(matchingStep(seed(20), "abcdef", now)).toBeNull();
  });

  it("writes the key as base32 text and a link", () => {
    expect(toBase32(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
    expect(inGroups("MZXW6YTBOI")).toBe("MZXW 6YTB OI");
    expect(totpUri(Buffer.from("foobar"), "a@b.test")).toBe(
      "otpauth://totp/Genyxo%3Aa%40b.test?secret=MZXW6YTBOI&issuer=Genyxo&algorithm=SHA1&digits=6&period=30",
    );
  });

  it("reads a recovery code with or without dashes", () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
    expect(plainRecoveryCode(code.toLowerCase())).toBe(
      code.replaceAll("-", ""),
    );
    expect(plainRecoveryCode("123456")).toBeNull();
  });
});
