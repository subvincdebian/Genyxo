import { createHash, randomBytes } from "node:crypto";
import { WORKSPACE_GRANT, type CodeStore } from "./native-login";
import { RealNativeAccountSessions } from "./real-native-account-sessions";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

function store(): CodeStore {
  const rows = new Map<string, string>();
  return {
    async create(key, raw) {
      rows.set(key, raw);
      return true;
    },
    async readLive(key) {
      return rows.get(key) ?? null;
    },
    async deleteIfLiveAndEqual(key, raw) {
      return rows.get(key) === raw && rows.delete(key);
    },
  };
}

describe("the desktop app in the list of devices", () => {
  it("is listed at sign-in and loses access when it is removed there", async () => {
    const now = Date.now();
    const browser = {
      accountId: 17,
      sessionId: hash(randomBytes(8).toString("hex")),
      sessionVersion: 2,
      expiresAtMs: now + 80_000,
    };
    const listed = new Map<string, typeof browser>([
      [browser.sessionId, browser],
    ]);
    const devices = {
      add: jest.fn(
        async (device: {
          id: string;
          accountId: number;
          sessionVersion: number;
          expiresAtMs: number;
        }) => void listed.set(device.id, { ...device, sessionId: device.id }),
      ),
      remove: jest.fn(
        async (_account: number, id: string) => void listed.delete(id),
      ),
    };
    const sessions = new RealNativeAccountSessions(
      { verifyAsync: jest.fn() },
      {
        findActive: async (_id, sid) => listed.get(sid) ?? null,
        findVersion: async () => 2,
      },
      store(),
      "https://genyxo.com",
      () => now,
      false,
      true,
      devices,
    );
    const issue = async () => {
      const made = await sessions.issueForActiveBrowserSession(
        browser,
        WORKSPACE_GRANT,
      );
      return made!.accessToken;
    };
    const first = await issue();
    expect(devices.add).toHaveBeenCalledWith(
      expect.objectContaining({ id: hash(first), accountId: 17 }),
    );
    expect(await sessions.fromNativeBearer(first)).not.toBeNull();
    listed.delete(hash(first));
    expect(await sessions.fromNativeBearer(first)).toBeNull();
    const second = await sessions.fromNativeBearer(await issue());
    await sessions.revokeCurrentNativeSession(second!);
    expect(devices.remove).toHaveBeenCalledTimes(1);
  });
});
