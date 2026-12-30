import { EventEmitter } from "node:events";
import { CanvasService, editPrompt, stripFence } from "./canvas.service";
import { PricingService } from "../pricing.service";

function createMockResponse() {
  const res = new EventEmitter() as any;
  res.destroyed = false;
  res.writable = true;
  res.chunks = [] as string[];
  res.setHeader = jest.fn();
  res.flushHeaders = jest.fn();
  res.write = jest.fn((chunk: string) => {
    res.chunks.push(chunk);
    return true;
  });
  res.end = jest.fn();
  return res;
}

describe("canvas editing", () => {
  it("removes a code fence wrapped around the reply", () => {
    expect(stripFence("```ts\nconst a = 1;\n```")).toBe("const a = 1;");
    expect(stripFence("Plain text")).toBe("Plain text");
  });

  it("asks for only the selection with its surroundings", () => {
    const content = "Intro paragraph.\n\nThe quick brown fox.\n\nOutro.";
    const start = content.indexOf("The quick");
    const { system, prompt } = editPrompt({
      content,
      language: "markdown",
      instruction: "Make it shorter",
      selection: { start, end: start + 20 },
    });
    expect(system).toContain("Rewrite only the SELECTION");
    expect(prompt).toContain("SELECTION (rewrite this):\nThe quick brown fox.");
    expect(prompt).toContain("TEXT BEFORE (unchanged):\nIntro paragraph.");
    expect(prompt).toContain("TEXT AFTER (unchanged):\n\n\nOutro.");
  });

  it("asks for the whole document when nothing is selected", () => {
    const { system, prompt } = editPrompt({
      content: "const a = 1;",
      language: "typescript",
      instruction: "Add types",
    });
    expect(system).toContain("return the complete updated document");
    expect(system).toContain("Keep the code's language");
    expect(prompt).toContain("DOCUMENT:\nconst a = 1;");
  });
});

describe("CanvasService.edit billing integrity", () => {
  const pricing = new PricingService();

  it("does NOT refund credits if SSE stream disconnects after tokens have already been sent", async () => {
    const res = createMockResponse();
    const chat = {
      streamText: jest.fn(async (_model, _sys, _prompt, onToken, signal) => {
        await onToken("partial ");
        res.emit("close");
        expect(signal.aborted).toBe(true);
        throw new Error("aborted");
      }),
    };
    const users = {
      deductCredits: jest.fn(async () => true),
      addCredits: jest.fn(async () => undefined),
      logTransaction: jest.fn(async () => undefined),
      getBalance: jest.fn(async () => 60),
    };
    const service = new CanvasService(
      chat as any,
      pricing,
      users as any,
      {} as any,
    );

    await service.edit(
      1,
      {
        content: "const a = 1;",
        language: "typescript",
        instruction: "Refactor",
        model: "openai/gpt-6.2-sol",
      },
      res,
    );

    expect(users.deductCredits).toHaveBeenCalledWith(1, 40);
    expect(users.addCredits).not.toHaveBeenCalled();
  });

  it("refunds at most once (idempotent settled flag) even if post-settlement call throws", async () => {
    const res = createMockResponse();
    const chat = {
      streamText: jest.fn(async (_model, _sys, _prompt, onToken) => {
        await onToken("const a: number = 1;");
      }),
    };
    const users = {
      deductCredits: jest.fn(async () => true),
      addCredits: jest.fn(async () => undefined),
      logTransaction: jest.fn(async () => undefined),
      getBalance: jest.fn(async () => {
        throw new Error("redis timeout");
      }),
    };
    const service = new CanvasService(
      chat as any,
      pricing,
      users as any,
      {} as any,
    );

    await service.edit(
      1,
      {
        content: "const a = 1;",
        language: "typescript",
        instruction: "Add types",
        model: "openai/gpt-6.2-sol",
      },
      res,
    );

    expect(users.deductCredits).toHaveBeenCalledWith(1, 40);
    expect(users.addCredits).not.toHaveBeenCalled();
  });

  it("refunds once when stream fails before any token is sent", async () => {
    const res = createMockResponse();
    const chat = {
      streamText: jest.fn(async () => {
        throw new Error("upstream down");
      }),
    };
    const users = {
      deductCredits: jest.fn(async () => true),
      addCredits: jest.fn(async () => undefined),
      logTransaction: jest.fn(async () => undefined),
      getBalance: jest.fn(async () => 100),
    };
    const service = new CanvasService(
      chat as any,
      pricing,
      users as any,
      {} as any,
    );

    await service.edit(
      1,
      {
        content: "const a = 1;",
        language: "typescript",
        instruction: "Add types",
        model: "openai/gpt-6.2-sol",
      },
      res,
    );

    expect(users.deductCredits).toHaveBeenCalledWith(1, 40);
    expect(users.addCredits).toHaveBeenCalledTimes(1);
    expect(users.addCredits).toHaveBeenCalledWith(1, 40);
  });
});
