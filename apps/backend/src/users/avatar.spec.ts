import { avatarReference, decodeAvatar } from "./avatar";

describe("avatar", () => {
  const png = `data:image/png;base64,${Buffer.from("png-bytes").toString("base64")}`;

  it("replaces an uploaded image with a short versioned URL", () => {
    const url = avatarReference(png);
    expect(url).toMatch(/^\/api\/profile\/avatar\?v=[0-9a-f]{16}$/);
    expect(avatarReference(png)).toBe(url);
    expect(avatarReference(`${png}AA`)).not.toBe(url);
  });

  it("passes remote avatars through and drops empty ones", () => {
    expect(avatarReference("https://lh3.example.test/a.jpg")).toBe(
      "https://lh3.example.test/a.jpg",
    );
    expect(avatarReference("")).toBeNull();
    expect(avatarReference(null)).toBeNull();
  });

  it("decodes only image data URLs", () => {
    expect(decodeAvatar(png)).toEqual({
      type: "image/png",
      body: Buffer.from("png-bytes"),
    });
    expect(decodeAvatar("data:image/jpg;base64,AAAA")?.type).toBe("image/jpeg");
    expect(decodeAvatar("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(decodeAvatar("data:text/html;base64,PGI+")).toBeNull();
    expect(decodeAvatar("https://example.test/a.png")).toBeNull();
  });
});
