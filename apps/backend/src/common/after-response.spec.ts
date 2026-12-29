import { afterResponse } from "./after-response";

const key = Symbol.for("@vercel/request-context");
const holder = globalThis as unknown as Record<symbol, unknown>;

describe("afterResponse", () => {
  afterEach(() => {
    delete holder[key];
  });

  it("asks the host to wait for the work", async () => {
    const waiting: Promise<unknown>[] = [];
    holder[key] = {
      get: () => ({
        waitUntil: (work: Promise<unknown>) => waiting.push(work),
      }),
    };
    let finished = false;
    afterResponse(
      new Promise<void>((resolve) => setTimeout(resolve, 5)).then(() => {
        finished = true;
      }),
    );
    expect(waiting).toHaveLength(1);
    await waiting[0];
    expect(finished).toBe(true);
  });

  it("reports a failure and never leaves it unhandled", async () => {
    const onError = jest.fn();
    afterResponse(Promise.reject(new Error("down")), onError);
    await new Promise((resolve) => setImmediate(resolve));
    expect(onError).toHaveBeenCalledWith(new Error("down"));
  });
});
