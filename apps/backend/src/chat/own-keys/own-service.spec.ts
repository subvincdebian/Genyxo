import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type OpenAI from "openai";
import { compatibleStream } from "./own-model-streams";
import { serviceAddress, serviceFetch } from "./own-service";

let port = 0;
jest.mock("node:https", () => {
  const http = jest.requireActual<typeof import("node:http")>("node:http");
  return {
    ...jest.requireActual<typeof import("node:https")>("node:https"),
    request: (url: URL, options: object, done: never) =>
      http.request(
        `http://127.0.0.1:${port}${url.pathname}`,
        { ...options, lookup: undefined },
        done,
      ),
  };
});

describe("addresses of other services", () => {
  it("accepts a public address in any usual form", () => {
    expect(serviceAddress(" api.deepseek.com ")).toBe(
      "https://api.deepseek.com",
    );
    expect(serviceAddress("https://api.x.ai/v1/chat/completions")).toBe(
      "https://api.x.ai/v1",
    );
    expect(serviceAddress("https://api.groq.com/openai/v1/")).toBe(
      "https://api.groq.com/openai/v1",
    );
  });

  it.each([
    "",
    "http://api.example.com/v1",
    "https://127.0.0.1/v1",
    "https://2130706433/v1",
    "https://10.0.0.5/v1",
    "https://169.254.169.254/latest",
    "https://[::1]/v1",
    "https://[::ffff:127.0.0.1]/v1",
    "https://localhost/v1",
    "https://redis/v1",
    "https://api.example.com:6379/v1",
    "https://user:pass@api.example.com/v1",
    "https://api.example.com/v1?next=1",
    "file:///etc/passwd",
  ])("refuses %s", (address) => {
    expect(() => serviceAddress(address)).toThrow("cannot be used");
  });
});

describe("requests to other services", () => {
  let server: Server;
  let seen: { auth?: string; body: string } = { body: "" };
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/move") {
        res.writeHead(302, { location: "http://127.0.0.1/" }).end();
        return;
      }
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        seen = { auth: req.headers.authorization, body };
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write("data: 1\n\n");
        res.end("data: 2\n\n");
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise((done) => server.close(done)));

  it("sends text and returns the stream", async () => {
    const reply = await serviceFetch("https://api.example.com/v1", {
      method: "POST",
      headers: { Authorization: "Bearer k" },
      body: "привет",
    });
    expect(reply.status).toBe(200);
    expect(await reply.text()).toBe("data: 1\n\ndata: 2\n\n");
    expect(seen).toEqual({ auth: "Bearer k", body: "привет" });
  });

  it("never follows a redirect or opens an inner address", async () => {
    await expect(serviceFetch("https://api.example.com/move")).rejects.toThrow(
      "cannot be used",
    );
    await expect(serviceFetch("https://192.168.0.1/v1")).rejects.toThrow(
      "cannot be used",
    );
  });
});

describe("compatible stream", () => {
  const request = {
    messages: [{ role: "user" as const, content: "Hi" }],
    tools: [{ type: "function" as const, function: { name: "find" } }],
    maxTokens: 50,
  };
  const open = (create: jest.Mock) =>
    compatibleStream(
      { chat: { completions: { create } } } as unknown as OpenAI,
      "m",
    );
  const { signal } = new AbortController();

  it("asks again without extras when a service does not know them", async () => {
    const create = jest
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("tools"), { status: 400 }))
      .mockResolvedValue([]);
    const send = open(create);
    await send(request, signal);
    await send(request, signal);
    expect(create).toHaveBeenCalledTimes(3);
    expect(create.mock.calls[0][0].tools).toHaveLength(1);
    expect(create.mock.calls[1][0]).toEqual({
      model: "m",
      messages: request.messages,
      stream: true,
    });
    expect(create.mock.calls[2][0].tools).toBeUndefined();
  });

  it("does not repeat a request refused for the key", async () => {
    const create = jest
      .fn()
      .mockRejectedValue(Object.assign(new Error("no"), { status: 401 }));
    await expect(open(create)(request, signal)).rejects.toThrow("no");
    expect(create).toHaveBeenCalledTimes(1);
  });
});
