import { STORAGE_BYTES, StorageQuota } from "./storage-quota.service";

describe("StorageQuota", () => {
  it("measures once, adds each write and refuses above the limit", async () => {
    const query = jest.fn(async (sql: string) => [
      { size: sql.includes("generated_media") ? STORAGE_BYTES - 100 : 0 },
    ]);
    const store = new Map<string, number>();
    const quota = new StorageQuota(
      { options: { type: "mysql" }, query } as never,
      {
        get: async (key: string) => store.get(key) ?? null,
        set: async (key: string, value: number) => void store.set(key, value),
        count: async (key: string, _ttl: number, by: number) =>
          void store.set(key, (store.get(key) ?? 0) + by),
      } as never,
    );
    await quota.reserve(7, 60);
    await expect(quota.reserve(7, 60)).rejects.toThrow("storage is full");
    await quota.reserve(7, 40);
    expect(query).toHaveBeenCalledTimes(4);
  });
});
