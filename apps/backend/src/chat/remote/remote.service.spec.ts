import type { RedisService } from "@liaoliaots/nestjs-redis";
import { RemoteService } from "./remote.service";

class FakeRedis {
  readonly values = new Map<string, string>();
  readonly lists = new Map<string, string[]>();
  get = async (key: string) => this.values.get(key) ?? null;
  set = async (key: string, value: string) => {
    this.values.set(key, value);
    return "OK";
  };
  getdel = async (key: string) => {
    const value = this.values.get(key) ?? null;
    this.values.delete(key);
    return value;
  };
  del = async (...keys: string[]) => {
    for (const key of keys) {
      this.values.delete(key);
      this.lists.delete(key);
    }
    return keys.length;
  };
  exists = async (key: string) => (this.values.has(key) ? 1 : 0);
  expire = async () => 1;
  pexpire = async () => 1;
  llen = async (key: string) => this.lists.get(key)?.length ?? 0;
  rpush = async (key: string, value: string) =>
    this.lists.set(key, [...(this.lists.get(key) ?? []), value]).size;
  lpop = async (key: string, count: number) => {
    const found = this.lists.get(key)?.splice(0, count) ?? [];
    return found.length ? found : null;
  };
}

const id = "11111111-1111-4111-8111-111111111111";
const command = (extra: object) => ({
  id: "22222222-2222-4222-8222-222222222222",
  ...extra,
});

describe("RemoteService", () => {
  let redis: FakeRedis;
  let remote: RemoteService;
  beforeEach(() => {
    redis = new FakeRedis();
    remote = new RemoteService({
      getOrThrow: () => redis,
    } as unknown as RedisService);
  });
  const connect = async () => {
    const { code } = await remote.open(41, id, "Fix the menu");
    const { token } = await remote.pair(41, id, code);
    return { code, token };
  };

  it("pairs one phone once and only inside the same account", async () => {
    const { code } = await remote.open(41, id, "Fix the menu");
    await expect(remote.pair(42, id, code)).rejects.toMatchObject({
      status: 404,
    });
    const { token } = await remote.pair(41, id, code);
    await expect(remote.pair(41, id, code)).rejects.toMatchObject({
      status: 403,
    });
    await expect(remote.view(41, id, "x".repeat(32))).rejects.toMatchObject({
      status: 403,
    });
    await expect(remote.view(42, id, token)).rejects.toMatchObject({
      status: 404,
    });
    expect(JSON.stringify([...redis.values])).not.toContain(token);
  });

  it("burns the code after a wrong guess", async () => {
    const { code } = await remote.open(41, id, "Chat");
    await expect(remote.pair(41, id, "y".repeat(32))).rejects.toMatchObject({
      status: 403,
    });
    await expect(remote.pair(41, id, code)).rejects.toMatchObject({
      status: 403,
    });
  });

  it("delivers each command once and only to a computer that is online", async () => {
    const { token } = await connect();
    const approve = command({ type: "approve", step: "local-3:0" });
    await expect(remote.send(41, id, token, approve)).rejects.toMatchObject({
      status: 409,
    });
    await remote.sync(41, id, { state: "waiting" });
    await remote.send(41, id, token, { ...approve, mode: "full" });
    await expect(remote.sync(41, id, undefined)).resolves.toMatchObject({
      paired: true,
      commands: [approve],
    });
    await expect(remote.sync(41, id, undefined)).resolves.toMatchObject({
      commands: [],
    });
  });

  it("refuses unknown commands, long text and big views", async () => {
    const { token } = await connect();
    await remote.sync(41, id, { state: "idle" });
    for (const body of [
      command({ type: "mode", text: "full" }),
      command({ type: "message", text: " " }),
      command({ type: "message", text: "a".repeat(2_001) }),
      command({ type: "approve", step: "../x y" }),
      { id: "1", type: "stop" },
    ])
      await expect(remote.send(41, id, token, body)).rejects.toMatchObject({
        status: 400,
      });
    await expect(
      remote.sync(41, id, { text: "a".repeat(70_000) }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("keeps the first deadline and ends for the phone when closed", async () => {
    const first = await remote.open(41, id, "Chat");
    const { token } = await remote.pair(41, id, first.code);
    const second = await remote.open(41, id, "Chat");
    expect(second.until).toBe(first.until);
    await remote.pair(41, id, second.code);
    await expect(remote.view(41, id, token)).rejects.toMatchObject({
      status: 403,
    });
    await remote.close(41, id);
    await expect(remote.sync(41, id, undefined)).rejects.toMatchObject({
      status: 404,
    });
    expect(redis.values.size).toBe(0);
  });
});
