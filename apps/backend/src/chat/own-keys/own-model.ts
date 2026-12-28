import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenerativeAI } from "@google/generative-ai";
import OpenAI from "openai";
import {
  isCustomProvider,
  type OwnModelInfo,
  type OwnProvider,
} from "./own-models";
import { serviceFetch } from "./own-service";
import {
  anthropicStream,
  compatibleStream,
  openAiStream,
  openRouterStream,
  type OpenOwnStream,
} from "./own-model-streams";

export interface OwnModel {
  readonly info: OwnModelInfo;
  readonly remoteId: string;
  readonly gemini: GoogleGenerativeAI | null;
  readonly open: OpenOwnStream;
  write(
    system: string,
    prompt: string,
    signal: AbortSignal,
    maxTokens?: number,
  ): AsyncGenerator<string>;
}

const TIMEOUT = 180_000;

function geminiStream(client: GoogleGenerativeAI, model: string) {
  return async function* (
    system: string,
    prompt: string,
    signal: AbortSignal,
    maxOutputTokens: number,
  ) {
    const result = await client
      .getGenerativeModel(
        { model, systemInstruction: system },
        { timeout: TIMEOUT },
      )
      .generateContentStream(
        {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens },
        },
        { signal },
      );
    result.response.catch(() => undefined);
    for await (const chunk of result.stream) yield chunk.text();
  };
}

function streamOf(
  provider: Exclude<OwnProvider, "google">,
  key: string,
  model: string,
  address: string,
): OpenOwnStream {
  const options = { apiKey: key, timeout: TIMEOUT, maxRetries: 1 };
  if (provider === "anthropic")
    return anthropicStream(
      new Anthropic({
        ...options,
        authToken: null,
        baseURL: "https://api.anthropic.com",
      }),
      model,
    );
  if (isCustomProvider(provider))
    return compatibleStream(
      new OpenAI({
        ...options,
        organization: null,
        project: null,
        baseURL: address,
        fetch: serviceFetch,
      }),
      model,
    );
  const client = new OpenAI({
    ...options,
    organization: null,
    project: null,
    baseURL:
      provider === "openai"
        ? "https://api.openai.com/v1"
        : "https://openrouter.ai/api/v1",
    ...(provider === "openrouter"
      ? { defaultHeaders: { "X-Title": "Genyxo AI" } }
      : {}),
  });
  return provider === "openai"
    ? openAiStream(client, model)
    : openRouterStream(client, model);
}

export function createOwnModel(
  info: OwnModelInfo,
  remoteId: string,
  key: string,
  address = "",
): OwnModel {
  if (info.provider === "google") {
    const gemini = new GoogleGenerativeAI(key);
    const stream = geminiStream(gemini, remoteId);
    return {
      info,
      remoteId,
      gemini,
      open: () => Promise.reject(new Error("Gemini has its own stream")),
      write: (system, prompt, signal, maxTokens = info.maxOutput) =>
        stream(system, prompt, signal, maxTokens),
    };
  }
  const open = streamOf(info.provider, key, remoteId, address);
  return {
    info,
    remoteId,
    gemini: null,
    open,
    async *write(system, prompt, signal, maxTokens = info.maxOutput) {
      const chunks = await open(
        {
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt },
          ],
          maxTokens,
        },
        signal,
      );
      for await (const chunk of chunks) {
        const text = chunk.choices?.[0]?.delta?.content;
        if (text) yield text;
      }
    },
  };
}
