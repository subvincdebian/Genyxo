import type { ConfigService } from "@nestjs/config";
import { VoiceService } from "./voice.service";

const answer = (status: number, body: unknown) =>
  ({
    ok: status === 200,
    status,
    json: () => Promise.resolve(body),
  }) as Response;
const speech = {
  candidates: [
    {
      content: {
        parts: [{ inlineData: { mimeType: "audio/L16", data: "AAAA" } }],
      },
    },
  ],
};

describe("speech recognition", () => {
  afterEach(() => jest.restoreAllMocks());

  it("asks the next model when the first one is overloaded", async () => {
    const text = JSON.stringify({ text: "Привет", language: "ru" });
    const request = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(answer(503, {}))
      .mockResolvedValueOnce(answer(429, {}))
      .mockResolvedValueOnce(
        answer(200, { candidates: [{ content: { parts: [{ text }] } }] }),
      );
    const voice = new VoiceService({
      get: (name: string) => (name === "GOOGLE_API_KEY" ? "test" : undefined),
    } as unknown as ConfigService);
    await expect(voice.transcribe("AAAA", "audio/webm")).resolves.toEqual({
      text: "Привет",
      language: "ru",
    });
    expect(new Set(request.mock.calls.map(([url]) => url)).size).toBe(3);
    request.mockResolvedValue(answer(503, {}));
    await expect(voice.transcribe("AAAA", "audio/webm")).rejects.toMatchObject({
      status: 502,
    });
  });
});

describe("speech synthesis", () => {
  const service = () =>
    new VoiceService({
      get: (name: string) => (name === "GOOGLE_API_KEY" ? "test" : undefined),
    } as unknown as ConfigService);
  afterEach(() => jest.restoreAllMocks());

  it("moves to the next model after a failure and remembers it", async () => {
    const voice = service();
    const request = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(answer(404, {}))
      .mockResolvedValueOnce(answer(200, speech))
      .mockResolvedValueOnce(answer(200, speech));
    await expect(voice.speak("Hi")).resolves.toEqual({
      audio: "AAAA",
      mimeType: "audio/L16",
    });
    await voice.speak("Hi again");
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls[2][0]).toBe(request.mock.calls[1][0]);
  });

  it("tells a spent quota from a broken service", async () => {
    const request = jest.spyOn(global, "fetch");
    request.mockResolvedValue(answer(429, {}));
    await expect(service().speak("Hi")).rejects.toMatchObject({ status: 429 });
    request.mockResolvedValue(answer(500, {}));
    await expect(service().speak("Hi")).rejects.toMatchObject({ status: 502 });
  });
});
