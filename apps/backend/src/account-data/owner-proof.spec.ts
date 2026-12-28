import { OwnerProof } from "./owner-proof.service";

describe("OwnerProof", () => {
  const before = process.env.JWT_SECRET;
  beforeEach(() => (process.env.JWT_SECRET = "owner-proof-test-secret"));
  afterAll(() => {
    if (before === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = before;
  });

  const setup = () => {
    const store = new Map<string, unknown>();
    const sent: string[] = [];
    const proof = new OwnerProof(
      {
        get: async (key: string) => store.get(key) ?? null,
        set: async (key: string, value: unknown) => void store.set(key, value),
        del: async (key: string) => void store.delete(key),
        count: async (key: string) => {
          store.set(key, Number(store.get(key) ?? 0) + 1);
          return store.get(key);
        },
      } as never,
      { findOneById: async () => ({ email: "owner@example.com" }) } as never,
      {
        sendOwnerCode: async (_email: string, code: string) =>
          void sent.push(code),
      } as never,
      { spend: async () => undefined } as never,
    );
    return { proof, sent, store };
  };

  it("opens only the place where the mailed code was entered", async () => {
    const { proof, sent, store } = setup();
    await expect(proof.require(1, "site:a")).rejects.toThrow("code");
    expect(await proof.ask(1, "site:a")).toEqual({ confirmed: false });
    expect([...store.values()]).not.toContain(sent[0]);
    await proof.confirm(1, "site:a", sent[0]);
    await proof.require(1, "site:a");
    await expect(proof.require(1, "site:b")).rejects.toThrow("code");
    await expect(proof.require(2, "site:a")).rejects.toThrow("code");
    await expect(proof.confirm(1, "site:b", sent[0])).rejects.toThrow("wrong");
  });

  it("stops guessing after ten wrong codes", async () => {
    const { proof, sent } = setup();
    await proof.ask(1, "app");
    const wrong = sent[0] === "000000" ? "111111" : "000000";
    for (let turn = 0; turn < 10; turn += 1)
      await expect(proof.confirm(1, "app", wrong)).rejects.toThrow("wrong");
    await expect(proof.confirm(1, "app", sent[0])).rejects.toThrow("Too many");
  });
});
