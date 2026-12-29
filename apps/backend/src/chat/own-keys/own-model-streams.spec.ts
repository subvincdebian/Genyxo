import type Anthropic from "@anthropic-ai/sdk";
import type OpenAI from "openai";
import {
  anthropicStream,
  openAiStream,
  type OwnChunk,
  type OwnRequest,
} from "./own-model-streams";

async function* stream(events: unknown[]) {
  for (const event of events) yield event;
}
async function all(chunks: AsyncIterable<OwnChunk>) {
  const result: OwnChunk[] = [];
  for await (const chunk of chunks) result.push(chunk);
  return result;
}
const signal = new AbortController().signal;
const tools: OwnRequest["tools"] = [
  {
    type: "function",
    function: {
      name: "find",
      description: "Find",
      parameters: { type: "object", properties: { q: { type: "string" } } },
    },
  },
];
const asked: OwnRequest = {
  messages: [
    { role: "system", content: "Be kind" },
    {
      role: "user",
      content: [
        { type: "text", text: "Look" },
        {
          type: "image_url",
          image_url: { url: "data:image/png;base64,AAAA" },
        },
      ],
    },
  ],
  tools,
  maxTokens: 1000,
};
const answered: OwnRequest = {
  ...asked,
  messages: [
    ...asked.messages,
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "c1",
          type: "function",
          function: { name: "find", arguments: '{"q":"a"}' },
        },
      ],
    },
    { role: "tool", tool_call_id: "c1", content: "found" },
  ],
};
const callChunk = {
  choices: [
    {
      delta: {
        tool_calls: [
          {
            index: 0,
            id: "c1",
            function: { name: "find", arguments: '{"q":"a"}' },
          },
        ],
      },
    },
  ],
};

describe("OpenAI responses stream", () => {
  it("runs a tool round trip and hands the reasoning back", async () => {
    const reasoning = { type: "reasoning", id: "r1", encrypted_content: "x" };
    const call = {
      type: "function_call",
      call_id: "c1",
      name: "find",
      arguments: '{"q":"a"}',
    };
    const create = jest
      .fn()
      .mockResolvedValueOnce(
        stream([
          { type: "response.output_item.done", item: reasoning },
          { type: "response.output_item.done", item: call },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 12 } },
          },
        ]),
      )
      .mockResolvedValueOnce(
        stream([{ type: "response.output_text.delta", delta: "Done" }]),
      );
    const open = openAiStream(
      { responses: { create } } as unknown as OpenAI,
      "gpt-6-sol",
    );
    expect(await all(await open(asked, signal))).toEqual([
      callChunk,
      { usage: { prompt_tokens: 12 } },
    ]);
    expect(create.mock.calls[0][0]).toMatchObject({
      instructions: "Be kind",
      store: false,
      include: ["reasoning.encrypted_content"],
      tools: [{ type: "function", name: "find", strict: false }],
    });
    expect(await all(await open(answered, signal))).toEqual([
      { choices: [{ delta: { content: "Done" } }] },
    ]);
    expect(create.mock.calls[1][0].input.slice(1)).toEqual([
      reasoning,
      call,
      { type: "function_call_output", call_id: "c1", output: "found" },
    ]);
  });

  it("reports a failure inside the stream", async () => {
    const create = jest.fn().mockResolvedValue(
      stream([
        {
          type: "response.failed",
          response: { error: { code: "rate_limit_exceeded", message: "slow" } },
        },
      ]),
    );
    const open = openAiStream(
      { responses: { create } } as unknown as OpenAI,
      "gpt-4o",
    );
    await expect(all(await open(asked, signal))).rejects.toMatchObject({
      status: 429,
    });
    expect(create.mock.calls[0][0]).not.toHaveProperty("include");
  });
});

describe("Anthropic stream", () => {
  it("runs a tool round trip and hands signed thinking back", async () => {
    const create = jest
      .fn()
      .mockResolvedValueOnce(
        stream([
          {
            type: "message_start",
            message: { usage: { input_tokens: 5, cache_read_input_tokens: 7 } },
          },
          {
            type: "content_block_start",
            index: 0,
            content_block: { type: "thinking", thinking: "", signature: "" },
          },
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "thinking_delta", thinking: "hm" },
          },
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "signature_delta", signature: "sig" },
          },
          { type: "content_block_stop", index: 0 },
          {
            type: "content_block_start",
            index: 1,
            content_block: {
              type: "tool_use",
              id: "c1",
              name: "find",
              input: {},
            },
          },
          {
            type: "content_block_delta",
            index: 1,
            delta: { type: "input_json_delta", partial_json: '{"q":' },
          },
          {
            type: "content_block_delta",
            index: 1,
            delta: { type: "input_json_delta", partial_json: '"a"}' },
          },
          { type: "content_block_stop", index: 1 },
        ]),
      )
      .mockResolvedValueOnce(stream([]));
    const open = anthropicStream(
      { messages: { create } } as unknown as Anthropic,
      "claude-x",
    );
    expect(await all(await open(asked, signal))).toEqual([
      { usage: { prompt_tokens: 12 } },
      { choices: [{ delta: { reasoning: "hm" } }] },
      callChunk,
    ]);
    expect(create.mock.calls[0][0]).toMatchObject({
      system: "Be kind",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Look" },
            {
              type: "image",
              source: {
                type: "base64",
                media_type: "image/png",
                data: "AAAA",
              },
            },
          ],
        },
      ],
    });
    await all(await open(answered, signal));
    expect(create.mock.calls[1][0].messages.slice(1)).toEqual([
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "hm", signature: "sig" },
          { type: "tool_use", id: "c1", name: "find", input: { q: "a" } },
        ],
      },
      {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "c1", content: "found" }],
      },
    ]);
  });
});
