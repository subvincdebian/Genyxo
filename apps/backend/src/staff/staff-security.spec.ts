import { Role } from "../users/role.enum";
import { User } from "../users/user.entity";
import { SecondStep } from "./second-step.service";
import { StaffAccess } from "./staff-access.service";
import { StaffArrival } from "./staff-arrival.service";
import { StaffMember } from "./staff-member.entity";
import type { StaffRole } from "./staff-roles";
import { StaffService } from "./staff.service";
import type { StaffActor } from "./staff.guard";
import { totpCode, totpStep } from "./totp";

const HOUR = 60 * 60 * 1000;

function memory() {
  const store = new Map<string, unknown>();
  return {
    store,
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: unknown) => void store.set(key, value),
    del: async (key: string) => void store.delete(key),
    take: async (key: string) => {
      const value = store.get(key) ?? null;
      store.delete(key);
      return value;
    },
    count: async (key: string) =>
      void store.set(key, Number(store.get(key) ?? 0) + 1),
  };
}

const fromBase32 = (text: string) => {
  const bits = [...text.replaceAll(" ", "")]
    .map((letter) =>
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        .indexOf(letter)
        .toString(2)
        .padStart(5, "0"),
    )
    .join("");
  return Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)),
  );
};

function setup(roles: Record<number, StaffRole>) {
  const cache = memory();
  const accounts = new Map<number, { id: number; email: string; role: Role }>();
  const rows = Object.entries(roles).map(([id, role]) => {
    accounts.set(Number(id), {
      id: Number(id),
      email: `person${id}@example.test`,
      role: role === "owner" || role === "admin" ? Role.ADMIN : Role.USER,
    });
    return {
      id: Number(id) + 100,
      userId: Number(id),
      role,
      status: "active",
      accessVersion: 1,
      totpSecret: null as string | null,
      totpConfirmedAt: null as Date | null,
      totpLastStep: 0,
      recoveryCodes: null as string[] | null,
      lastSeenAt: new Date(),
    };
  });
  const find = (where: Record<string, unknown>) =>
    rows.filter((row) =>
      Object.entries(where).every(
        ([key, value]) => (row as Record<string, unknown>)[key] === value,
      ),
    );
  const manager = {
    find: async (_entity: unknown, options: { where: object }) =>
      find(options.where as never),
    findOne: async (
      entity: unknown,
      { where }: { where: Record<string, unknown> },
    ) =>
      entity === User
        ? ([...accounts.values()].find((user) =>
            where.id ? user.id === where.id : user.email === where.email,
          ) ?? null)
        : (find(where)[0] ?? null),
    findOneOrFail: async (
      _entity: unknown,
      { where }: { where: { id: number } },
    ) => accounts.get(where.id),
    save: async (_entity: unknown, value: { id: number }) =>
      Object.assign(
        rows.find((row) => row.id === value.id)!,
        value,
      ),
    delete: async (_entity: unknown, id: number) =>
      void rows.splice(
        rows.findIndex((row) => row.id === id),
        1,
      ),
    update: async (entity: unknown, id: number, values: object) =>
      void Object.assign(
        entity === StaffMember
          ? rows.find((row) => row.id === id)!
          : accounts.get(id)!,
        values,
      ),
    transaction: async (work: (m: unknown) => unknown) => work(manager),
  };
  const members = {
    manager,
    findOne: async ({ where }: { where: Record<string, unknown> }) =>
      find(where)[0] ?? null,
    findOneOrFail: async ({ where }: { where: Record<string, unknown> }) => ({
      ...find(where)[0],
    }),
    count: async () => rows.length,
    save: async (value: { id: number }) => manager.save(StaffMember, value),
    update: async (
      where: { id: number; totpLastStep?: { value: number } } | number,
      values: object,
    ) => {
      const id = typeof where === "number" ? where : where.id;
      const row = rows.find((item) => item.id === id)!;
      if (
        typeof where === "object" &&
        where.totpLastStep &&
        !(row.totpLastStep < where.totpLastStep.value)
      )
        return { affected: 0 };
      Object.assign(row, values);
      return { affected: 1 };
    },
  };
  const audit = { record: jest.fn(async () => undefined) };
  const access = new StaffAccess(members as never, cache as never);
  const step = new SecondStep(
    members as never,
    access,
    audit as never,
    cache as never,
  );
  const service = new StaffService(
    members as never,
    access,
    { invalidateUserCache: async () => undefined } as never,
    { notify: async () => undefined } as never,
    audit as never,
  );
  const actor = (userId: number): StaffActor => ({
    userId,
    role: roles[userId],
    sessionId: `session-${userId}`,
    accessVersion: rows.find((row) => row.userId === userId)!.accessVersion,
    ipAddress: null,
    userAgent: "test",
  });
  return { rows, accounts, access, step, service, actor, audit, cache };
}

describe("Second step", () => {
  const start = new Date("2026-12-28T10:00:00.000Z").getTime();
  const secret = process.env.JWT_SECRET;
  afterAll(() => {
    if (secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secret;
  });
  beforeEach(() => {
    process.env.JWT_SECRET = "isolated-regression-test-secret";
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    jest.setSystemTime(start);
  });
  afterEach(() => jest.useRealTimers());

  async function ready() {
    const kit = setup({ 1: "owner" });
    const actor = kit.actor(1);
    const { key, link } = await kit.step.begin(actor);
    const secret = fromBase32(key);
    const code = (now = Date.now()) => totpCode(secret, totpStep(now));
    return { ...kit, actor, key, link, code };
  }

  it("keeps the key encrypted and the recovery codes hashed", async () => {
    const { step, actor, code, rows, key } = await ready();
    expect(rows[0].totpSecret).not.toContain(key.replaceAll(" ", ""));
    const { recoveryCodes } = await step.confirm(actor, code());
    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    for (const saved of rows[0].recoveryCodes!)
      expect(saved).toMatch(/^[0-9a-f]{64}$/);
    await expect(step.begin(actor)).rejects.toThrow("already set up");
  });

  it("never accepts one code twice", async () => {
    const { step, actor, code } = await ready();
    const used = code();
    await step.confirm(actor, used);
    await expect(step.enter(actor, used)).rejects.toThrow("already used");
    jest.setSystemTime(start + 30_000);
    await expect(step.enter(actor, code())).resolves.toBeUndefined();
    await expect(step.enter(actor, code(start))).rejects.toThrow();
  });

  it("spends each recovery code once", async () => {
    const { step, actor, code } = await ready();
    const { recoveryCodes } = await step.confirm(actor, code());
    await expect(step.enter(actor, recoveryCodes[0])).resolves.toBeUndefined();
    await expect(step.enter(actor, recoveryCodes[0])).rejects.toThrow();
    await expect(step.enter(actor, recoveryCodes[1])).resolves.toBeUndefined();
  });

  it("stops after ten wrong codes, even for the right one", async () => {
    const { step, actor, code, audit } = await ready();
    await step.confirm(actor, code());
    for (let attempt = 0; attempt < 10; attempt++)
      await expect(step.enter(actor, "000000")).rejects.toThrow("wrong");
    jest.setSystemTime(start + 60_000);
    await expect(step.enter(actor, code())).rejects.toThrow("Too many");
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "STAFF_CODE_REJECTED" }),
    );
  });

  it("opens the portal for 12 hours and sensitive actions for 15 minutes", async () => {
    const { step, access, actor, code } = await ready();
    expect(await access.pass(actor)).toBeNull();
    await step.confirm(actor, code());
    expect((await access.pass(actor))?.fresh).toBe(true);
    expect((await access.pass(actor, start + 16 * 60_000))?.fresh).toBe(false);
    expect(await access.pass(actor, start + 12 * HOUR)).toBeNull();
    expect(await access.pass({ ...actor, sessionId: "another" })).toBeNull();
    expect(await access.pass({ ...actor, accessVersion: 2 })).toBeNull();
  });
});

describe("Team", () => {
  it.each(["suspend", "remove"] as const)(
    "does not let the last owner go (%s)",
    async (action) => {
      const { service, actor, rows } = setup({ 1: "owner", 2: "admin" });
      await expect(service[action](actor(1), 1)).rejects.toThrow(
        "last active owner",
      );
      expect(rows[0]).toMatchObject({ role: "owner", status: "active" });
    },
  );

  it("does not demote the last owner, and does once there are two", async () => {
    const { service, actor, rows, accounts } = setup({
      1: "owner",
      2: "admin",
    });
    await expect(service.changeRole(actor(1), 1, "admin")).rejects.toThrow(
      "last active owner",
    );
    await service.changeRole(actor(1), 2, "owner");
    await service.changeRole(actor(1), 1, "investor");
    expect(rows.map((row) => row.role)).toEqual(["investor", "owner"]);
    expect(accounts.get(1)!.role).toBe(Role.USER);
  });

  it("keeps owners and administrators out of an administrator's reach", async () => {
    const { service, actor } = setup({
      1: "owner",
      2: "admin",
      3: "admin",
      4: "support",
    });
    await expect(service.suspend(actor(2), 1)).rejects.toThrow("Only an owner");
    await expect(service.suspend(actor(2), 3)).rejects.toThrow("Only an owner");
    await expect(service.changeRole(actor(2), 4, "admin")).rejects.toThrow(
      "Only an owner",
    );
    await expect(service.resetSecondStep(actor(2), 4)).rejects.toThrow(
      "Only an owner",
    );
    await service.changeRole(actor(2), 4, "finance");
  });

  it("closes the person's open portal sessions when the role changes", async () => {
    const { service, access, actor, accounts } = setup({
      1: "owner",
      2: "admin",
    });
    const before = actor(2);
    await access.grant(before);
    expect(await access.pass(before)).not.toBeNull();
    await service.suspend(actor(1), 2);
    expect(await access.pass(actor(2))).toBeNull();
    expect(accounts.get(2)!.role).toBe(Role.USER);
    await service.restore(actor(1), 2);
    expect(accounts.get(2)!.role).toBe(Role.ADMIN);
  });
});

describe("Moving to the portal address", () => {
  const before = process.env.ADMIN_HOST;
  afterEach(() => {
    if (before === undefined) delete process.env.ADMIN_HOST;
    else process.env.ADMIN_HOST = before;
  });

  const kit = () => {
    const { access, actor, cache, rows } = setup({ 1: "owner" });
    const auth = { login: jest.fn(async () => ({ access_token: "token" })) };
    const arrival = new StaffArrival(
      cache as never,
      access,
      { findAuthUserById: async (id: number) => ({ id }) } as never,
      auth as never,
    );
    return { arrival, actor: actor(1), rows };
  };
  const browser = { headers: { "user-agent": "test" } };

  it("stays on the same site without a separate address", async () => {
    delete process.env.ADMIN_HOST;
    const { arrival, actor } = kit();
    expect(await arrival.leave(actor)).toEqual({ url: "/admin" });
  });

  it("takes a link once, in the same browser, while access is unchanged", async () => {
    process.env.ADMIN_HOST = "team.example.test";
    const { arrival, actor, rows } = kit();
    const code = async () => (await arrival.leave(actor)).url.split("code=")[1];
    const first = await code();
    await expect(arrival.arrive(first, browser)).resolves.toBeTruthy();
    await expect(arrival.arrive(first, browser)).rejects.toThrow("expired");
    await expect(
      arrival.arrive(await code(), { headers: { "user-agent": "other" } }),
    ).rejects.toThrow("expired");
    const late = await code();
    rows[0].accessVersion = 2;
    await expect(arrival.arrive(late, browser)).rejects.toThrow("expired");
  });
});
