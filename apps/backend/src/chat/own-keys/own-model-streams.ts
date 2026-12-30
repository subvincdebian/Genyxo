import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;
type ChatTool = OpenAI.Chat.Completions.ChatCompletionTool;
type ResponseItem = OpenAI.Responses.ResponseInputItem;

export interface OwnRequest {
  readonly messages: readonly ChatMessage[];
  readonly tools?: readonly ChatTool[];
  readonly maxTokens: number;
}

export interface OwnChunk {
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  choices?: {
    delta?: {
      content?: string | null;
      reasoning?: string;
      tool_calls?: {
        index: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }[];
    };
  }[];
}

export type OpenOwnStream = (
  request: OwnRequest,
  signal: AbortSignal,
) => Promise<AsyncIterable<OwnChunk>>;

type Part = { text: string } | { image: string };

const REASONING = /^(?:o\d|gpt-(?:[5-9]|\d{2}))(?!.*chat)/;
const BLANK = "(empty)";

const say = (content: string): OwnChunk => ({
  choices: [{ delta: { content } }],
});
const think = (reasoning: string): OwnChunk => ({
  choices: [{ delta: { reasoning } }],
});
const call = (
  index: number,
  id: string,
  name: string,
  args: string,
): OwnChunk => ({
  choices: [
    {
      delta: {
        tool_calls: [{ index, id, function: { name, arguments: args } }],
      },
    },
  ],
});
const sent = (prompt_tokens: number): OwnChunk => ({
  usage: { prompt_tokens },
});

function partsOf(content: ChatMessage["content"]): Part[] {
  if (typeof content === "string") return [{ text: content }];
  const parts: Part[] = [];
  for (const part of content ?? []) {
    if (part.type === "text") parts.push({ text: part.text });
    else if (part.type === "image_url")
      parts.push({ image: part.image_url.url });
  }
  return parts;
}

const textOf = (content: ChatMessage["content"]) =>
  partsOf(content)
    .map((part) => ("text" in part ? part.text : ""))
    .join("\n");

const systemOf = (messages: readonly ChatMessage[]) =>
  messages
    .filter((message) => message.role === "system")
    .map((message) => textOf(message.content))
    .join("\n\n");

const callsOf = (message: ChatMessage) =>
  message.role === "assistant"
    ? (message.tool_calls ?? []).filter((item) => item.type === "function")
    : [];

const functionsOf = (tools: readonly ChatTool[] | undefined) =>
  (tools ?? []).flatMap((tool) =>
    tool.type === "function" ? [tool.function] : [],
  );

const failed = (message: string, status: number) =>
  Object.assign(new Error(message), { status });

export function openRouterStream(client: OpenAI, model: string): OpenOwnStream {
  return ({ messages, tools, maxTokens }, signal) =>
    client.chat.completions.create(
      {
        model,
        messages: [...messages],
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: maxTokens,
        ...(tools?.length ? { tools: [...tools] } : {}),
      },
      { signal },
    );
}

export function compatibleStream(client: OpenAI, model: string): OpenOwnStream {
  let plain = false;
  return async ({ messages, tools, maxTokens }, signal) => {
    const create = (simple: boolean) =>
      client.chat.completions.create(
        {
          model,
          messages: [...messages],
          stream: true,
          ...(simple
            ? {}
            : {
                stream_options: { include_usage: true },
                max_tokens: maxTokens,
                ...(tools?.length ? { tools: [...tools] } : {}),
              }),
        },
        { signal },
      );
    if (plain) return create(true);
    try {
      return await create(false);
    } catch (error) {
      const { status } = error as { status?: unknown };
      if (
        (status !== 400 && status !== 422) ||
        messages.some((message) => message.role === "tool")
      )
        throw error;
      const reply = await create(true);
      plain = true;
      return reply;
    }
  };
}

export function responsesInput(
  messages: readonly ChatMessage[],
  turns: ReadonlyMap<string, ResponseItem[]>,
): ResponseItem[] {
  const input: ResponseItem[] = [];
  for (const message of messages) {
    if (message.role === "user")
      input.push({
        role: "user",
        content: partsOf(message.content).map((part) =>
          "text" in part
            ? { type: "input_text", text: part.text }
            : { type: "input_image", image_url: part.image, detail: "auto" },
        ),
      });
    else if (message.role === "tool")
      input.push({
        type: "function_call_output",
        call_id: message.tool_call_id,
        output: textOf(message.content),
      });
    else if (message.role === "assistant") {
      const calls = callsOf(message);
      const kept = calls.length ? turns.get(calls[0].id) : undefined;
      if (kept) {
        input.push(...kept);
        continue;
      }
      const text = textOf(message.content);
      if (text) input.push({ role: "assistant", content: text });
      for (const item of calls)
        input.push({
          type: "function_call",
          call_id: item.id,
          name: item.function.name,
          arguments: item.function.arguments,
        });
    }
  }
  return input;
}

export function openAiStream(client: OpenAI, model: string): OpenOwnStream {
  const turns = new Map<string, ResponseItem[]>();
  return async ({ messages, tools, maxTokens }, signal) => {
    const functions = functionsOf(tools);
    const events = await client.responses.create(
      {
        model,
        instructions: systemOf(messages),
        input: responsesInput(messages, turns),
        stream: true,
        store: false,
        max_output_tokens: maxTokens,
        ...(REASONING.test(model)
          ? { include: ["reasoning.encrypted_content" as const] }
          : {}),
        ...(functions.length
          ? {
              tools: functions.map((tool) => ({
                type: "function" as const,
                name: tool.name,
                description: tool.description,
                parameters: tool.parameters ?? {
                  type: "object",
                  properties: {},
                },
                strict: false,
              })),
            }
          : {}),
      },
      { signal },
    );
    return (async function* (): AsyncGenerator<OwnChunk> {
      const items: ResponseItem[] = [];
      let first = "";
      let count = 0;
      for await (const event of events) {
        if (
          event.type === "response.output_text.delta" ||
          event.type === "response.refusal.delta"
        )
          yield say(event.delta);
        else if (event.type === "response.output_item.done") {
          items.push(event.item as ResponseItem);
          if (event.item.type === "function_call") {
            first ||= event.item.call_id;
            yield call(
              count++,
              event.item.call_id,
              event.item.name,
              event.item.arguments,
            );
          }
        } else if (
          event.type === "response.completed" ||
          event.type === "response.incomplete"
        ) {
          if (event.response.usage)
            yield sent(event.response.usage.input_tokens);
        } else if (event.type === "response.failed")
          throw failed(
            event.response.error?.message ?? "response failed",
            event.response.error?.code === "rate_limit_exceeded" ? 429 : 502,
          );
        else if (event.type === "error")
          throw failed(`${event.message} ${event.code ?? ""}`, 502);
      }
      if (first) turns.set(first, items);
    })();
  };
}

function imageBlock(url: string): Anthropic.ImageBlockParam | null {
  const match =
    /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(url);
  return match
    ? {
        type: "image",
        source: {
          type: "base64",
          media_type: match[1] as Anthropic.Base64ImageSource["media_type"],
          data: match[2],
        },
      }
    : null;
}

export function anthropicMessages(
  messages: readonly ChatMessage[],
  turns: ReadonlyMap<string, Anthropic.ContentBlockParam[]>,
): Anthropic.MessageParam[] {
  const result: Anthropic.MessageParam[] = [];
  const push = (
    role: "user" | "assistant",
    content: Anthropic.ContentBlockParam[],
  ) => {
    const last = result.at(-1);
    if (last?.role === role && Array.isArray(last.content))
      last.content.push(...content);
    else result.push({ role, content: [...content] });
  };
  for (const message of messages) {
    if (message.role === "tool")
      push("user", [
        {
          type: "tool_result",
          tool_use_id: message.tool_call_id,
          content: textOf(message.content),
        },
      ]);
    else if (message.role === "user" || message.role === "assistant") {
      const calls = callsOf(message);
      const kept = calls.length ? turns.get(calls[0].id) : undefined;
      if (kept) {
        push("assistant", kept);
        continue;
      }
      const content: Anthropic.ContentBlockParam[] = [];
      for (const part of partsOf(message.content)) {
        if ("image" in part) {
          const image = imageBlock(part.image);
          if (image) content.push(image);
        } else if (part.text.trim())
          content.push({ type: "text", text: part.text });
      }
      for (const item of calls)
        content.push({
          type: "tool_use",
          id: item.id,
          name: item.function.name,
          input: parsed(item.function.arguments),
        });
      if (!content.length) content.push({ type: "text", text: BLANK });
      if (!result.length && message.role === "assistant")
        push("user", [{ type: "text", text: BLANK }]);
      push(message.role, content);
    }
  }
  return result;
}

function parsed(value: string): Record<string, unknown> {
  try {
    const result: unknown = JSON.parse(value || "{}");
    return result && typeof result === "object" && !Array.isArray(result)
      ? (result as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function anthropicStream(
  client: Anthropic,
  model: string,
): OpenOwnStream {
  const turns = new Map<string, Anthropic.ContentBlockParam[]>();
  return async ({ messages, tools, maxTokens }, signal) => {
    const functions = functionsOf(tools);
    const system = systemOf(messages);
    const events = await client.messages.create(
      {
        model,
        max_tokens: maxTokens,
        messages: anthropicMessages(messages, turns),
        stream: true,
        cache_control: { type: "ephemeral" },
        ...(system.trim() ? { system } : {}),
        ...(functions.length
          ? {
              tools: functions.map((tool) => ({
                name: tool.name,
                description: tool.description,
                input_schema: {
                  properties: {},
                  ...tool.parameters,
                  type: "object" as const,
                },
              })),
            }
          : {}),
      },
      { signal },
    );
    return (async function* (): AsyncGenerator<OwnChunk> {
      const blocks: Anthropic.ContentBlockParam[] = [];
      const inputs = new Map<number, string>();
      let first = "";
      let count = 0;
      for await (const event of events) {
        if (event.type === "message_start") {
          const { usage } = event.message;
          yield sent(
            usage.input_tokens +
              (usage.cache_read_input_tokens ?? 0) +
              (usage.cache_creation_input_tokens ?? 0),
          );
        } else if (event.type === "content_block_start") {
          blocks[event.index] = {
            ...event.content_block,
          };
        } else if (event.type === "content_block_delta") {
          const block = blocks[event.index];
          const { delta } = event;
          if (delta.type === "text_delta") {
            if (block?.type === "text") block.text += delta.text;
            yield say(delta.text);
          } else if (delta.type === "thinking_delta") {
            if (block?.type === "thinking") block.thinking += delta.thinking;
            if (delta.thinking) yield think(delta.thinking);
          } else if (delta.type === "signature_delta") {
            if (block?.type === "thinking") block.signature = delta.signature;
          } else if (delta.type === "input_json_delta")
            inputs.set(
              event.index,
              (inputs.get(event.index) ?? "") + delta.partial_json,
            );
        } else if (event.type === "content_block_stop") {
          const block = blocks[event.index];
          if (block?.type === "tool_use") {
            const input = inputs.get(event.index) || "{}";
            block.input = parsed(input);
            first ||= block.id;
            yield call(count++, block.id, block.name, input);
          }
        }
      }
      if (first)
        turns.set(
          first,
          blocks.filter(
            (block) => block && (block.type !== "text" || block.text.trim()),
          ),
        );
    })();
  };
}
