import { MockActivityEnvironment } from "@temporalio/testing";
import { recordAgentRunOutcome } from "./agent.activities";
import { ingestDocument, markDocumentFailed } from "./ingestion.activities";
import { markMediaFailed } from "./media.activities";

const realFetch = globalThis.fetch;

function answer(handler: (url: string, init?: RequestInit) => Response) {
  const seen: { url: string; body: any }[] = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    return handler(url, init);
  }) as typeof fetch;
  return seen;
}

const document = {
  sourceId: 7,
  userId: 1,
  projectId: 2,
  title: "notes.txt",
  mimeType: "text/plain",
  maxCharacters: 1_000_000,
  maxMemoryMb: 100_000,
};

describe("Worker reports", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete process.env.OPENAI_API_KEY;
  });

  it("fail loudly so that Temporal repeats them", async () => {
    answer(() => new Response("", { status: 503 }));
    await expect(
      recordAgentRunOutcome({ runId: "r", status: "completed", stepsExecuted: 1, tokensUsed: 1, finalText: "" }),
    ).rejects.toThrow("503");
    await expect(markDocumentFailed({ sourceId: 1, error: "x" })).rejects.toThrow("503");
    await expect(markMediaFailed({ mediaId: "m", error: "x" })).rejects.toThrow("503");
  });

  it("read the document by its id and save it in parts", async () => {
    const seen = answer((url) =>
      url.endsWith("/knowledge/7/file")
        ? new Response("word ".repeat(60_000))
        : new Response("{}"),
    );
    const result = await new MockActivityEnvironment().run(ingestDocument, document);
    const saved = seen.filter((call) => call.url.endsWith("/knowledge/persist"));
    expect(saved.length).toBeGreaterThan(1);
    expect(saved.map((call) => call.body.from)).toEqual(saved.map((_, index) => index * 200));
    expect(saved.reduce((sum, call) => sum + call.body.chunks.length, 0)).toBe(result.chunks);
    expect(saved.every((call) => call.body.total === result.chunks)).toBe(true);
    expect(result.embeddingsFailed).toBeUndefined();
  });

  it("mark a document whose embeddings failed after repeating them", async () => {
    process.env.OPENAI_API_KEY = "test-only";
    const seen = answer((url) =>
      url.includes("api.openai.com")
        ? new Response("", { status: 500 })
        : url.endsWith("/file")
          ? new Response("some text")
          : new Response("{}"),
    );
    const result = await new MockActivityEnvironment().run(ingestDocument, document);
    expect(seen.filter((call) => call.url.includes("api.openai.com"))).toHaveLength(3);
    expect(result).toMatchObject({ chunks: 1, embeddingsGenerated: 0, embeddingsFailed: true });
    expect(seen.at(-1)?.body.embeddingsFailed).toBe(true);
  });
});
