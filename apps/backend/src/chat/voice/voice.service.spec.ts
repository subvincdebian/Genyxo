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

describe("a transcript that was cut off", () => {
  const service = (whisper = false) =>
    new VoiceService({
      get: (name: string) =>
        name === "GOOGLE_API_KEY" || (whisper && name === "GROQ_API_KEY")
          ? "test"
          : undefined,
    } as unknown as ConfigService);
  const said = (text: string, finishReason?: string) =>
    answer(200, {
      candidates: [{ content: { parts: [{ text }] }, finishReason }],
    });
  const whole = JSON.stringify({ text: "Вся речь целиком", language: "ru" });
  afterEach(() => jest.restoreAllMocks());

  it("is asked for again instead of passing for silence", async () => {
    const request = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(said('{"text": "Вся ре', "MAX_TOKENS"))
      .mockResolvedValueOnce(said(whole, "STOP"));
    await expect(service().transcribe("AAAA", "audio/webm")).resolves.toEqual({
      text: "Вся речь целиком",
      language: "ru",
    });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("goes to Whisper first", async () => {
    jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(said('{"text": "Вся', "MAX_TOKENS"))
      .mockResolvedValueOnce(
        answer(200, { text: "Вся речь целиком", language: "russian" }),
      );
    await expect(
      service(true).transcribe("AAAA", "audio/webm"),
    ).resolves.toMatchObject({ text: "Вся речь целиком" });
  });

  it("keeps the longest beginning when no model finishes", async () => {
    jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        said('{"text": "Вся \\"речь\\" це\\u04', "MAX_TOKENS"),
      )
      .mockResolvedValueOnce(said('{"text": "Вся', "MAX_TOKENS"))
      .mockResolvedValueOnce(answer(503, {}));
    await expect(service().transcribe("AAAA", "audio/webm")).resolves.toEqual({
      text: 'Вся "речь" це',
      language: "uk",
    });
  });

  it("does not pass a refusal for silence while another model is down", async () => {
    jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(said("", "SAFETY"))
      .mockResolvedValue(answer(503, {}));
    await expect(
      service().transcribe("AAAA", "audio/webm"),
    ).rejects.toMatchObject({ status: 502 });
  });

  it("does not trust an empty Whisper answer after real words", async () => {
    jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(said('{"text": "Вся', "MAX_TOKENS"))
      .mockResolvedValueOnce(answer(200, { text: "", language: "" }))
      .mockResolvedValueOnce(said(whole, "STOP"));
    await expect(
      service(true).transcribe("AAAA", "audio/webm"),
    ).resolves.toMatchObject({ text: "Вся речь целиком" });
  });

  it("still takes an empty answer for silence, and keeps long speech", async () => {
    const long = "слово ".repeat(1_500).trim();
    const request = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(said('{"text": "", "language": ""}', "STOP"))
      .mockResolvedValueOnce(
        said(JSON.stringify({ text: long, language: "ru" }), "STOP"),
      );
    const voice = service();
    await expect(voice.transcribe("AAAA", "audio/webm")).resolves.toEqual({
      text: "",
      language: "",
    });
    expect(request).toHaveBeenCalledTimes(1);
    await expect(voice.transcribe("AAAA", "audio/webm")).resolves.toMatchObject(
      { text: long },
    );
  });
});

describe("speech synthesis", () => {
  const service = () =>
    new VoiceService({
      get: (name: string) => (name === "GOOGLE_API_KEY" ? "test" : undefined),
    } as unknown as ConfigService);
  afterEach(() => jest.restoreAllMocks());

  it("remembers a spent model, but not one failed request", async () => {
    const voice = service();
    const request = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(answer(500, {}))
      .mockResolvedValueOnce(answer(429, {}))
      .mockResolvedValue(answer(200, speech));
    await expect(voice.speak("Hi")).resolves.toEqual({
      audio: "AAAA",
      mimeType: "audio/L16",
    });
    await voice.speak("Hi again");
    expect(request).toHaveBeenCalledTimes(4);
    expect(request.mock.calls[3][0]).toBe(request.mock.calls[0][0]);
    expect(request.mock.calls[2][0]).not.toBe(request.mock.calls[1][0]);
  });

  it("tells a spent quota from a broken service", async () => {
    const request = jest.spyOn(global, "fetch");
    request.mockResolvedValue(answer(429, {}));
    await expect(service().speak("Hi")).rejects.toMatchObject({ status: 429 });
    request.mockResolvedValue(answer(500, {}));
    await expect(service().speak("Hi")).rejects.toMatchObject({ status: 502 });
  });
});
