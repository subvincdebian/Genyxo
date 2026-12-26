import { avatarReference, decodeAvatar, remoteAvatar } from "./avatar";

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

describe("remote avatar", () => {
  const link = "https://lh3.googleusercontent.com/a/photo=s96-c";
  const answer = (body: BodyInit, type: string, status = 200) =>
    jest
      .spyOn(global, "fetch")
      .mockResolvedValue(
        new Response(body, { status, headers: { "content-type": type } }),
      );
  afterEach(() => jest.restoreAllMocks());

  it("loads a sign-in provider's picture without following redirects", async () => {
    const fetched = answer("jpeg", "image/jpeg; charset=binary");
    await expect(remoteAvatar(link)).resolves.toEqual({
      type: "image/jpeg",
      body: Buffer.from("jpeg"),
    });
    expect(fetched).toHaveBeenCalledWith(
      new URL(link),
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("never requests any other address", async () => {
    const fetched = answer("x", "image/png");
    for (const url of [
      "http://lh3.googleusercontent.com/a",
      "https://googleusercontent.com.example.org/a",
      "https://lh3.googleusercontent.com:8443/a",
      "https://user:pass@lh3.googleusercontent.com/a",
      "https://127.0.0.1/a",
      "not a link",
      "",
      null,
    ])
      await expect(remoteAvatar(url)).resolves.toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("drops errors, other types and oversized pictures", async () => {
    answer("no", "image/png", 404);
    await expect(remoteAvatar(link)).resolves.toBeNull();
    answer("<svg/>", "image/svg+xml");
    await expect(remoteAvatar(link)).resolves.toBeNull();
    answer(new Uint8Array(2 * 1024 * 1024 + 1), "image/png");
    await expect(remoteAvatar(link)).resolves.toBeNull();
  });
});
