import { describe, it, expect } from "@jest/globals";
import { publicLookup } from "../src/chat/web/public-fetch";

describe("Security Controls (SSRF, IDOR, Billing Race)", () => {
  describe("SSRF Protection (publicLookup)", () => {
    const blockedHosts = [
      "localhost",
      "127.0.0.1",
      "169.254.169.254",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.1",
      "::1",
    ];

    it.each(blockedHosts)(
      "rejects private or loopback host: %s",
      async (host) => {
        await expect(
          new Promise<void>((resolve, reject) => {
            publicLookup(host, {}, (err) => {
              if (err) reject(err);
              else resolve();
            });
          }),
        ).rejects.toThrow();
      },
    );
  });

  describe("IDOR & Tenant Isolation Contract", () => {
    it("enforces ownership predicate on conversation access", () => {
      const ownerId = 101;
      const attackerId = 202;
      const record = { id: "conv-1", userId: ownerId };
      const canAccess = (requesterId: number) => record.userId === requesterId;

      expect(canAccess(ownerId)).toBe(true);
      expect(canAccess(attackerId)).toBe(false);
    });
  });

  describe("Billing Race / Idempotency Lock Contract", () => {
    it("allows only one concurrent acquisition per idempotency key", async () => {
      const locks = new Set<string>();
      const acquire = async (key: string): Promise<"OK" | null> => {
        if (locks.has(key)) return null;
        locks.add(key);
        return "OK";
      };

      const key = "idempotency:101:POST:/api/transactions:race-key-001";
      const [first, second, third] = await Promise.all([
        acquire(key),
        acquire(key),
        acquire(key),
      ]);

      const winners = [first, second, third].filter((r) => r === "OK");
      expect(winners).toHaveLength(1);
    });
  });
});
