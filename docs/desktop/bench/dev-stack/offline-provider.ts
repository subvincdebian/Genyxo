import { mockHearing, mockReply } from "./mock-model.ts";

type Completion = {
  model: string;
  stream?: boolean;
  messages: { role: string; content: unknown }[];
};

const network = globalThis.fetch;
const encoder = new TextEncoder();

function reply(input: Completion, signal: AbortSignal | null | undefined) {
  const text = mockReply(input.messages);
  const base = { id: "mock", created: 0, model: input.model };
  if (!input.stream)
    return Response.json({
      ...base,
      object: "chat.completion",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: text },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (delta: object, finish_reason: string | null) =>
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              ...base,
              object: "chat.completion.chunk",
              choices: [{ index: 0, delta, finish_reason }],
            })}\n\n`,
          ),
        );
      await new Promise((resolve) => setTimeout(resolve, 600));
      for (const content of text.match(/[\s\S]{1,12}/g) ?? []) {
        if (signal?.aborted) {
          controller.error(new DOMException("Aborted", "AbortError"));
          return;
        }
        send({ content }, null);
        await new Promise((resolve) => setTimeout(resolve, 18));
      }
      send({}, "stop");
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(body, {
    headers: { "content-type": "text/event-stream" },
  });
}

globalThis.fetch = async (target, init) => {
  const url = String(target instanceof Request ? target.url : target);
  if (url === "https://openrouter.ai/api/v1/chat/completions") {
    const raw =
      target instanceof Request ? await target.text() : String(init?.body);
    return reply(JSON.parse(raw) as Completion, init?.signal);
  }
  if (
    url.startsWith("https://generativelanguage.googleapis.com/v1beta/models/")
  )
    return mockHearing(String(init?.body), init?.signal);
  return network(target, init);
};
