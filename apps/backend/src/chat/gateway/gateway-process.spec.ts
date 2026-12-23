import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { ConfigService } from "@nestjs/config";
import { AiGatewayClient } from "./ai-gateway.client";

/** Optional Go binary smoke. The only simulation is a local, deterministic
 * provider socket. Child env is explicit: no real provider credentials, host
 * profile, Redis settings, or provider URLs inherited from the computer. */
const bin = process.env.GENYXO_GATEWAY_QA_BIN;
(bin ? it : it.skip)(
  "Account -> packaged Go gateway -> provider transport: complete, cut, explicit Stop",
  async () => {
    let calls = 0;
    let mode: "complete" | "cut" | "wait" = "complete";
    let upstreamClosed!: () => void;
    const wasStopped = new Promise<void>((resolve) => {
      upstreamClosed = resolve;
    });
    const answer = async (req: IncomingMessage, res: ServerResponse) => {
      for await (const _ of req) {
        /* consume synthetic turn only */
      }
      if (req.url !== "/v1/chat/completions") {
        res.writeHead(404).end();
        return;
      }
      calls++;
      res.writeHead(200, { "content-type": "text/event-stream" });
      if (mode === "wait") res.once("close", upstreamClosed);
      res.write('data: {"choices":[{"delta":{"content":"QA"}}]}\n\n');
      if (mode === "complete")
        res.end(
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        );
      else if (mode === "cut") res.end();
    };
    const provider = createServer((req, res) => void answer(req, res));
    await new Promise<void>((ok) => provider.listen(0, "127.0.0.1", ok));
    const mock =
      "http://127.0.0.1:" + (provider.address() as AddressInfo).port + "/v1";
    const reserved = createServer();
    await new Promise<void>((ok) => reserved.listen(0, "127.0.0.1", ok));
    const addr = "127.0.0.1:" + (reserved.address() as AddressInfo).port;
    await new Promise<void>((ok) => reserved.close(() => ok()));
    const child = spawn(bin!, [], {
      windowsHide: true,
      stdio: "ignore",
      env: {
        ...(process.env.SystemRoot
          ? { SystemRoot: process.env.SystemRoot }
          : {}),
        AI_GATEWAY_ADDR: addr,
        AI_GATEWAY_INTERNAL_TOKEN: "test-only",
        OPENAI_BASE_URL: mock,
        OPENAI_API_KEY: "test-only",
        ANTHROPIC_BASE_URL: mock,
        GEMINI_BASE_URL: mock,
        OPENROUTER_BASE_URL: mock,
        SEMANTIC_CACHE_ENABLED: "false",
        CONTEXT_COMPRESSION_ENABLED: "false",
      },
    });
    const exit = once(child, "exit").catch(() => undefined);
    const url = "http://" + addr;
    const client = new AiGatewayClient(
      new ConfigService({
        AI_GATEWAY_URL: url,
        AI_GATEWAY_INTERNAL_TOKEN: "test-only",
      }),
    );
    const body = {
      model: "qa-example",
      messages: [{ role: "user", content: "protocol check" }],
      cancel_on_disconnect: true,
    };
    try {
      let ready = false;
      for (let i = 0; i < 100 && child.exitCode === null; i++) {
        if (
          await fetch(url + "/healthz")
            .then((r) => r.ok)
            .catch(() => false)
        ) {
          ready = true;
          break;
        }
        await delay(30);
      }
      expect(ready).toBe(true);
      const run = async () => {
        const types: string[] = [];
        for await (const e of client.streamChat(body)) types.push(e.type);
        return types;
      };
      expect(await run()).toEqual(["started", "delta", "usage", "done"]);
      mode = "cut";
      expect(await run()).toEqual(["started", "delta", "error"]);
      mode = "wait";
      const stop = new AbortController();
      const stream = client.streamChat(body, stop.signal);
      // Wait for a real provider delta, not merely ACK of a request.
      expect((await stream.next()).value?.type).toBe("started");
      expect((await stream.next()).value?.type).toBe("delta");
      stop.abort();
      await expect(stream.next()).rejects.toThrow();
      await wasStopped;
      expect(calls).toBe(3);
    } finally {
      child.kill();
      await exit;
      provider.closeAllConnections();
      await new Promise<void>((ok) => provider.close(() => ok()));
    }
  },
  15000,
);
