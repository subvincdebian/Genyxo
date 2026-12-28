import { MediaController } from "./media.controller";
import { mediaLink, withMediaLinks } from "./media-link";

const id = "6c1f6f1e-2c39-4b7e-9f8e-1d6b9b7a0c11";

describe("generated files", () => {
  const secret = process.env.JWT_SECRET;
  beforeAll(() => {
    process.env.JWT_SECRET = "s".repeat(40);
  });
  afterAll(() => {
    if (secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secret;
  });
  const media = {
    owner: async () => 7,
    status: async () => ({ id, status: "ready" }),
  };
  const controller = new MediaController(media as never);
  const query = (link: string) =>
    Object.fromEntries(new URL(link, "https://x").searchParams) as {
      until: string;
      key: string;
    };

  it("open for the owner only", async () => {
    await expect(
      controller.status(id, {}, { user: { id: 7 } }),
    ).resolves.toMatchObject({ id });
    await expect(
      controller.status(id, {}, { user: { id: 8 } }),
    ).rejects.toThrow("not found");
    await expect(controller.status(id, {}, {})).rejects.toThrow("not found");
  });

  it("open by a signed link until it expires", async () => {
    await expect(
      controller.status(id, query(mediaLink(id, 7)), {}),
    ).resolves.toMatchObject({ id });
    await expect(
      controller.status(id, query(mediaLink(id, 8)), {}),
    ).rejects.toThrow("not found");
    await expect(
      controller.status(
        id,
        query(mediaLink(id, 7, Date.now() - 3 * 3_600_000)),
        {},
      ),
    ).rejects.toThrow("not found");
  });

  it("signs the files of a shared chat", () => {
    const text = withMediaLinks(`![a](/api/chat/media/${id}) and text`, 7);
    expect(text).toMatch(/until=\d+&key=[\w-]{43}\) and text$/);
    expect(withMediaLinks(text, 7)).toBe(text);
  });
});
