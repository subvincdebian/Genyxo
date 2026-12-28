import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  baseLanguage,
  detectTextLanguage,
  languageName,
} from "../language/language";

type GeminiPart = {
  text?: string;
  inlineData?: { mimeType: string; data: string };
};
type GeminiResponse = {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  error?: { message?: string };
};

/**
 * Speech for voice conversations through the Gemini API: transcription with
 * language detection, and speech synthesis that works in any language the
 * user spoke. Both use the server's Gemini key, never the browser's.
 */
/** Whisper names languages in English; the app works with codes. */
const WHISPER_LANGUAGES: Record<string, string> = {
  english: "en",
  ukrainian: "uk",
  russian: "ru",
  german: "de",
  french: "fr",
  spanish: "es",
  italian: "it",
  portuguese: "pt",
  polish: "pl",
  czech: "cs",
  slovak: "sk",
  turkish: "tr",
  dutch: "nl",
  swedish: "sv",
  romanian: "ro",
  japanese: "ja",
  korean: "ko",
  chinese: "zh",
  arabic: "ar",
  hindi: "hi",
  indonesian: "id",
  vietnamese: "vi",
  belarusian: "be",
  kazakh: "kk",
  georgian: "ka",
  hebrew: "he",
  greek: "el",
  finnish: "fi",
  danish: "da",
  norwegian: "no",
  hungarian: "hu",
  bulgarian: "bg",
  serbian: "sr",
  croatian: "hr",
};

const HEAR_TRY = 12_000;
const HEAR_SPARES = ["gemini-3.1-flash-lite", "gemini-3.6-flash"];
const HEAR_TOKENS = 8_192;
const MAX_HEARD = 12_000;
const SPEAK_TIME = 26_000;

type Heard = Readonly<{ text: string; language: string }>;

class UnfinishedTranscript extends BadGatewayException {
  constructor(readonly heard: string) {
    super("The voice service could not process this request.");
  }
}

function beginning(raw: string) {
  const text = /"text"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(raw)?.[1] ?? "";
  try {
    return String(
      JSON.parse(
        `"${text.replace(/\p{Cc}/gu, " ").replace(/\\u[\da-f]{0,3}$/i, "")}"`,
      ),
    ).trim();
  } catch {
    return "";
  }
}

function readTranscript(raw: string, finishReason = "STOP"): Heard {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new UnfinishedTranscript(beginning(raw));
  }
  const { text, language } = (value ?? {}) as Record<string, unknown>;
  if (typeof text !== "string") throw new UnfinishedTranscript("");
  if (finishReason !== "STOP") throw new UnfinishedTranscript(text.trim());
  return { text, language: typeof language === "string" ? language : "" };
}

@Injectable()
export class VoiceService {
  private readonly logger = new Logger(VoiceService.name);

  constructor(private readonly config: ConfigService) {}

  /** TTS models whose quota ran out, with the time to try them again. */
  private readonly exhausted = new Map<string, number>();

  /** Speech to text on Groq's free Whisper, as {text, language}. */
  private async whisper(audio: string, mimeType: string, language?: string) {
    const key = this.config.get<string>("GROQ_API_KEY");
    if (!key) return null;
    const type = mimeType.split(";")[0] || "audio/webm";
    const extension = type.split("/")[1]?.replace("x-", "") || "webm";
    const form = new FormData();
    form.append(
      "file",
      new Blob([Buffer.from(audio, "base64")], { type }),
      `speech.${extension === "mpeg" ? "mp3" : extension}`,
    );
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "verbose_json");
    form.append("temperature", "0");
    if (language) form.append("language", language);
    const response = await fetch(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!response.ok) throw new Error(`Whisper ${response.status}`);
    const data = (await response.json()) as {
      text?: string;
      language?: string;
    };
    return {
      text: String(data.text || "").trim(),
      language:
        WHISPER_LANGUAGES[String(data.language || "").toLowerCase()] ||
        language ||
        "",
    };
  }

  private async gemini(
    model: string,
    body: unknown,
    timeout = 45_000,
  ): Promise<GeminiResponse> {
    const key = this.config.get<string>("GOOGLE_API_KEY");
    if (!key || key.startsWith("your_"))
      throw new ServiceUnavailableException(
        "Voice needs a Gemini API key on the server.",
      );
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      },
    );
    const data = (await response.json().catch(() => ({}))) as GeminiResponse;
    if (!response.ok) {
      this.logger.warn(
        `Gemini ${model} ${response.status}: ${data.error?.message}`,
      );
      if (response.status === 429)
        throw new HttpException(
          "The voice service is busy. Try again in a moment.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      throw new BadGatewayException(
        "The voice service could not process this request.",
      );
    }
    return data;
  }

  async transcribe(
    audio: string,
    mimeType: string,
    hints: { sessionLanguage?: string; likely?: string[] } = {},
  ) {
    const session = baseLanguage(hints.sessionLanguage);
    const likely = [
      ...new Set([session, ...(hints.likely || [])].filter(Boolean)),
    ];
    const context = [
      session
        ? `This conversation has been in ${languageName(session)} (${session}). Keep that language unless the speaker clearly switched to another one.`
        : "",
      likely.length
        ? `This speaker usually uses, most likely first: ${likely.map((code) => `${languageName(code)} (${code})`).join(", ")}. When the audio could be several related languages, prefer these.`
        : "",
      'Tell close languages apart by their sounds and words: Ukrainian (і, ї, є, ґ, "що", "привіт") is not Russian, Belarusian, Slovak, Polish or Portuguese. Write each language in its own script, Ukrainian and Russian in Cyrillic.',
    ]
      .filter(Boolean)
      .join(" ");
    const model =
      this.config.get<string>("VOICE_TRANSCRIBE_MODEL") ||
      "gemini-3.5-flash-lite";
    // Gemini first (it tells close languages apart best); Groq's Whisper
    // takes over when Gemini's small free speech quota runs out or it fails.
    let unfinished = "";
    const ask = async (name: string): Promise<Heard> => {
      const data = await this.gemini(
        name,
        {
          contents: [
            {
              parts: [
                {
                  inlineData: { mimeType: mimeType.split(";")[0], data: audio },
                },
                {
                  text: `Transcribe the speech exactly, in the language it is spoken (never translate). ${context} Reply with JSON only: {"text": string, "language": BCP-47 code}. If there is no intelligible speech, return {"text": "", "language": ""}.`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            maxOutputTokens: HEAR_TOKENS,
            temperature: 0,
            // Transcription needs no reasoning; skipping it saves about half a second.
            ...(name.startsWith("gemini-3")
              ? { thinkingConfig: { thinkingLevel: "minimal" } }
              : {}),
          },
        },
        HEAR_TRY,
      );
      const answer = data.candidates?.[0];
      try {
        return readTranscript(
          answer?.content?.parts?.map((part) => part.text || "").join("") ?? "",
          answer?.finishReason,
        );
      } catch (error) {
        if (
          error instanceof UnfinishedTranscript &&
          error.heard.length > unfinished.length
        )
          unfinished = error.heard;
        throw error;
      }
    };
    let parsed: Heard;
    try {
      parsed = await ask(model);
    } catch (error) {
      const whisper = await this.whisper(audio, mimeType, session).catch(
        () => null,
      );
      if (whisper && (whisper.text || !unfinished)) {
        this.logger.warn(
          `Transcription moved to Groq Whisper: ${(error as Error)?.message?.slice(0, 120)}`,
        );
        parsed = whisper;
      } else {
        const spares = HEAR_SPARES.filter((name) => name !== model);
        parsed = await spares
          .reduce<Promise<Heard>>(
            (attempt, name) => attempt.catch(() => ask(name)),
            Promise.reject(
              error instanceof Error ? error : new Error("unavailable"),
            ),
          )
          .catch((last: unknown) => {
            if (!unfinished && !(last instanceof UnfinishedTranscript))
              throw last;
            this.logger.warn("No model finished the transcript");
            return { text: unfinished, language: "" };
          });
      }
    }

    const text = parsed.text.trim().slice(0, MAX_HEARD);
    const reported = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(parsed.language)
      ? baseLanguage(parsed.language)
      : "";
    // The transcript's own letters outrank the model's label when they
    // clearly disagree (Cyrillic text is never Slovak or Portuguese).
    const written = detectTextLanguage(text);
    const latinOnly = /^[\p{Script=Latin}\P{L}]*$/u.test(text);
    const language = written && (!latinOnly || !reported) ? written : reported;
    return { text, language: text ? language || session : "" };
  }

  /**
   * Speaks text with the chosen voice. Free-tier keys allow only a few TTS
   * requests a day per model, so a model that hits its quota is skipped for
   * an hour and the next one is tried.
   */
  async speak(text: string, language?: string, voice?: string) {
    const configured = this.config.get<string>("VOICE_TTS_MODEL");
    const models = [
      ...new Set(
        [
          configured,
          "gemini-3.8-flash-lite-tts",
          "gemini-3.8-flash-tts",
          "gemini-3.1-flash-tts-preview",
          "gemini-2.5-flash-preview-tts",
        ].filter((model): model is string => Boolean(model)),
      ),
    ].filter((model) => (this.exhausted.get(model) || 0) < Date.now());
    const voiceName =
      voice || this.config.get<string>("VOICE_TTS_VOICE") || "Kore";
    const started = Date.now();
    let failure: unknown;
    for (const model of models) {
      const left = SPEAK_TIME - (Date.now() - started);
      if (left < 3_000) break;
      try {
        const data = await this.gemini(
          model,
          {
            contents: [{ parts: [{ text }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                ...(language ? { languageCode: language } : {}),
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
            },
          },
          Math.min(left, 14_000),
        );
        const audio = data.candidates?.[0]?.content?.parts?.find(
          (part) => part.inlineData,
        )?.inlineData;
        if (!audio?.data)
          throw new BadGatewayException("The voice service returned no audio.");
        return { audio: audio.data, mimeType: audio.mimeType };
      } catch (error) {
        const status = error instanceof HttpException ? error.getStatus() : 0;
        if (status === Number(HttpStatus.SERVICE_UNAVAILABLE)) throw error;
        const spent = status === Number(HttpStatus.TOO_MANY_REQUESTS);
        if (!spent) failure = error;
        this.exhausted.set(model, Date.now() + (spent ? 60 : 5) * 60_000);
      }
    }
    if (failure)
      throw new BadGatewayException(
        "The voice service could not process this request.",
      );
    throw new HttpException(
      "The voice quota for today is used up.",
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
