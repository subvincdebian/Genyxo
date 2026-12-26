import type { DataSource } from "typeorm";
import { User } from "../users/user.entity";
import { AuthSession } from "../users/auth-session.entity";
import {
  NATIVE_DISPLAY_NAME_GRANT,
  NativeDisplayNameService,
  nativeDisplayNameInput,
} from "./native-display-name";

const now = 1_800_000_000_000;
const actor = { accountId: 44, sessionId: "native:" + "a".repeat(64) };
const permission = {
  ...actor,
  scope: NATIVE_DISPLAY_NAME_GRANT,
  parentSessionId: "b".repeat(64),
  parentSessionVersion: 4,
  expiresAtMs: now + 60_000,
};
const body = { name: "  Нова назва  ", expectedName: "Old name" };

function fixture() {
  const events: string[] = [];
  const user = {
    id: 44,
    name: body.expectedName as string | null,
    sessionVersion: 4,
  };
  const parent = {
    id: permission.parentSessionId,
    userId: 44,
    sessionVersion: 4,
    revokedAt: null as Date | null,
    expiresAt: new Date(now + 90_000),
  };
  const findOne = jest.fn(async (type: unknown) =>
    type === User ? user : parent,
  );
  const update = jest.fn(async () => {
    events.push("write");
    return { affected: 1 };
  });
  const runner = {
    manager: { findOne, update },
    isTransactionActive: false,
    connect: jest.fn(),
    startTransaction: jest.fn(async () => {
      runner.isTransactionActive = true;
    }),
    commitTransaction: jest.fn(async () => {
      runner.isTransactionActive = false;
      events.push("commit");
    }),
    rollbackTransaction: jest.fn(async () => {
      runner.isTransactionActive = false;
      events.push("rollback");
    }),
    release: jest.fn(async () => {
      events.push("release");
    }),
  };
  const source = {
    isInitialized: true,
    options: { type: "mysql" },
    createQueryRunner: jest.fn(() => runner),
  };
  const reader = jest.fn().mockResolvedValue(permission);
  const check = jest.fn().mockResolvedValue(true);
  const del = jest.fn(async () => {
    events.push("invalidate");
  });
  const service = new NativeDisplayNameService(
    source as unknown as DataSource,
    { readDisplayNamePermission: reader, stillAllowsDisplayNameWrite: check },
    { del },
    () => now,
  );
  return {
    service,
    runner,
    reader,
    check,
    del,
    user,
    parent,
    source,
    events,
    update,
    findOne,
  };
}

describe("isolated native display name write contract", () => {
  it("uses exact known JSON keys, NFC for the new name, untouched expected values and bounded codepoints", () => {
    expect(
      nativeDisplayNameInput({
        name: "  E\u0301lia ",
        expectedName: " E\u0301lia",
      }),
    ).toEqual({ name: "Élia", expectedName: " E\u0301lia" });
    expect(
      nativeDisplayNameInput({ name: "𐍈".repeat(50), expectedName: null }),
    ).not.toBeNull();
    for (const bad of [
      null,
      [],
      { name: "Good name" },
      { name: "Good name", expectedName: 18 },
      { ...body, password: "secret field" },
      { ...body, userId: 9 },
      { ...body, name: "\u202evalid" },
      { ...body, name: "tab\ttext" },
      { ...body, name: "<p>not data</p>" },
      { ...body, name: "𐍈".repeat(51) },
      { ...body, expectedName: "x".repeat(256) },
    ])
      expect(nativeDisplayNameInput(bad)).toBeNull();
  });

  it("publishes an unmodified baseline only to the separately approved live writer", async () => {
    const x = fixture();
    x.user.name = "  Exact baseline  ";
    await expect(x.service.baseline(actor)).resolves.toEqual({
      status: "ready",
      version: 1,
      expectedName: "  Exact baseline  ",
    });
    x.user.name = "Legacy\u202ename";
    await expect(x.service.baseline(actor)).resolves.toEqual({
      status: "conflict",
    });
    x.check.mockResolvedValueOnce(false);
    await expect(x.service.baseline(actor)).resolves.toEqual({
      status: "denied",
    });
    x.reader.mockResolvedValueOnce(null);
    await expect(x.service.baseline(actor)).resolves.toEqual({
      status: "denied",
    });
    expect(x.update).not.toHaveBeenCalled();
    expect(x.del).not.toHaveBeenCalled();
  });

  it("writes only the live owner's name on master, then invalidates its existing profile cache after commit", async () => {
    const { service, runner, source, check, del, findOne, update, events } =
      fixture();
    await expect(service.change(actor, body)).resolves.toEqual({
      status: "saved",
      name: "Нова назва",
    });
    expect(source.createQueryRunner).toHaveBeenCalledWith("master");
    expect(findOne).toHaveBeenNthCalledWith(
      1,
      User,
      expect.objectContaining({
        where: { id: 44 },
        select: ["id", "name", "sessionVersion"],
        lock: { mode: "pessimistic_write" },
      }),
    );
    expect(findOne).toHaveBeenNthCalledWith(
      2,
      AuthSession,
      expect.objectContaining({
        where: { id: permission.parentSessionId, userId: 44 },
        lock: { mode: "pessimistic_write" },
      }),
    );
    expect(check).toHaveBeenCalledWith(permission);
    expect(update).toHaveBeenCalledWith(
      User,
      { id: 44 },
      { name: "Нова назва" },
    );
    expect(runner.rollbackTransaction).not.toHaveBeenCalled();
    expect(del).toHaveBeenCalledWith("user_profile:44");
    expect(events).toEqual(["write", "commit", "release", "invalidate"]);
  });

  it("never treats profile/history read, differently scoped/missing/expired permission or owner as consent", async () => {
    const { service, source, reader } = fixture();
    for (const denied of [
      null,
      { ...permission, scope: "personal.profile.read.v1" },
      { ...permission, scope: "personal.history.read.v1" },
      { ...permission, accountId: 18 },
      { ...permission, sessionId: "native:" + "c".repeat(64) },
      { ...permission, expiresAtMs: now },
    ]) {
      reader.mockResolvedValueOnce(denied);
      await expect(service.change(actor, body)).resolves.toEqual({
        status: "denied",
      });
    }
    expect(source.createQueryRunner).not.toHaveBeenCalled();
  });

  it("denies revocation in the actual authorization interval and rolls back without changing name", async () => {
    const x = fixture();
    x.check.mockResolvedValueOnce(false);
    await expect(x.service.change(actor, body)).resolves.toEqual({
      status: "denied",
    });
    x.findOne
      .mockResolvedValueOnce(x.user)
      .mockResolvedValueOnce({ ...x.parent, revokedAt: new Date(now) });
    await expect(x.service.change(actor, body)).resolves.toEqual({
      status: "denied",
    });
    x.user.sessionVersion++;
    await expect(x.service.change(actor, body)).resolves.toEqual({
      status: "denied",
    });
    expect(x.update).not.toHaveBeenCalled();
    expect(x.del).not.toHaveBeenCalled();
    expect(x.runner.rollbackTransaction).toHaveBeenCalledTimes(3);
  });

  it("compares actual stored bytes, including NULL, without silently overwriting another save", async () => {
    const x = fixture();
    await expect(
      x.service.change(actor, { ...body, expectedName: "old name" }),
    ).resolves.toEqual({ status: "conflict" });
    await expect(
      x.service.change(actor, { ...body, name: body.expectedName }),
    ).resolves.toEqual({ status: "unchanged", name: body.expectedName });
    expect(x.update).not.toHaveBeenCalled();
    x.findOne.mockResolvedValueOnce({ ...x.user, name: null });
    await expect(
      x.service.change(actor, { ...body, expectedName: null }),
    ).resolves.toEqual({ status: "saved", name: "Нова назва" });
  });

  it("does not turn an uncertain commit into success or retry, and does not retry a successful commit after cache failure", async () => {
    const x = fixture();
    x.runner.commitTransaction.mockRejectedValueOnce(
      new Error("fixture commit failure"),
    );
    await expect(x.service.change(actor, body)).resolves.toEqual({
      status: "unavailable",
    });
    expect(x.update).toHaveBeenCalledTimes(1);
    expect(x.del).not.toHaveBeenCalled();
    x.del.mockRejectedValueOnce(new Error("fixture cache failure"));
    await expect(x.service.change(actor, body)).resolves.toEqual({
      status: "saved",
      name: "Нова назва",
    });
    expect(x.update).toHaveBeenCalledTimes(2);
  });
});
