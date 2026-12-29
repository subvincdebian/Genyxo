import { Test, TestingModule } from "@nestjs/testing";
import { UsersService } from "./users.service";

import { getRepositoryToken } from "@nestjs/typeorm";
import { User } from "./user.entity";
import {
  Transaction,
  TransactionType,
} from "../transactions/transaction.entity";
import { RedisCacheService } from "../common/redis-cache.service";
import { Role } from "./role.enum";

describe("UsersService", () => {
  let service: UsersService;
  let otherReplica: UsersService;
  const query = jest.fn();
  const repository = {
    findOne: jest.fn(),
    save: jest.fn(),
    manager: { query, transaction: jest.fn() },
  };
  const sharedCache = new Map<string, unknown>();
  const redisCache = {
    get: jest.fn((key: string) =>
      Promise.resolve(sharedCache.get(key) ?? null),
    ),
    set: jest.fn((key: string, value: unknown) => {
      sharedCache.set(key, value);
      return Promise.resolve();
    }),
    del: jest.fn((...keys: string[]) => {
      keys.forEach((key) => sharedCache.delete(key));
      return Promise.resolve();
    }),
    invalidate: jest.fn((id: number) => {
      sharedCache.delete(`user_auth:${id}`);
      return Promise.resolve();
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    sharedCache.clear();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: repository },
        { provide: getRepositoryToken(Transaction), useValue: {} },
        { provide: RedisCacheService, useValue: redisCache },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
    const replicaModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: repository },
        { provide: getRepositoryToken(Transaction), useValue: {} },
        { provide: RedisCacheService, useValue: redisCache },
      ],
    }).compile();
    otherReplica = replicaModule.get(UsersService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("saves the voice, dictation and every shortcut the settings page offers", async () => {
    query.mockResolvedValue([{ settings: { voice: "Puck" } }]);
    await expect(
      service.updateInteractionSettings(7, {
        voice: "Puck",
        callLanguage: "uk",
        dictationEnabled: false,
        shortcuts: {
          copyCode: { binding: "Ctrl+Shift+Semicolon", enabled: true },
          settings: { binding: "Ctrl+Comma", enabled: true },
        },
      }),
    ).resolves.toEqual({ voice: "Puck" });
    for (const patch of [
      { voice: "<b>" },
      { dictationEnabled: "yes" },
      { shortcuts: { unknown: { binding: "Ctrl+KeyA", enabled: true } } },
      { role: "ADMIN" },
    ])
      await expect(
        service.updateInteractionSettings(7, patch),
      ).rejects.toThrow();
  });

  describe("a charge with a reference", () => {
    const setup = (paid: object | null, affected = 1) => {
      const update = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected }),
      };
      const manager = {
        findOne: jest.fn(),
        existsBy: jest.fn().mockResolvedValue(Boolean(paid)),
        findOneBy: jest.fn().mockResolvedValue(paid),
        insert: jest.fn(),
        delete: jest.fn(),
        increment: jest.fn(),
        createQueryBuilder: () => update,
      };
      repository.manager.transaction.mockImplementation(
        (_level: string, work: (own: typeof manager) => unknown) =>
          work(manager),
      );
      return { manager, update };
    };

    it("locks the person, takes the credits and leaves one entry", async () => {
      const { manager } = setup(null);
      await expect(service.chargeOnce(7, 2, "ref", "Notes")).resolves.toBe(
        true,
      );
      expect(manager.findOne.mock.calls[0][1]).toMatchObject({
        lock: { mode: "pessimistic_write" },
      });
      expect(manager.insert).toHaveBeenCalledWith(
        Transaction,
        expect.objectContaining({
          userId: 7,
          externalId: "ref",
          creditsAmount: -2,
          type: TransactionType.SPEND,
        }),
      );
      expect(redisCache.invalidate).toHaveBeenCalledWith(7);
    });

    it("takes nothing for a paid reference or an empty balance", async () => {
      const paid = setup({ id: 1 });
      await expect(service.chargeOnce(7, 2, "ref", "Notes")).resolves.toBe(
        true,
      );
      expect(paid.update.execute).not.toHaveBeenCalled();
      const poor = setup(null, 0);
      await expect(service.chargeOnce(7, 2, "ref", "Notes")).resolves.toBe(
        false,
      );
      expect(poor.manager.insert).not.toHaveBeenCalled();
    });

    it("returns a charge only while its entry exists", async () => {
      const paid = setup({ id: 4, creditsAmount: -2 });
      await service.refundCharge(7, "ref");
      expect(paid.manager.delete).toHaveBeenCalledWith(Transaction, 4);
      expect(paid.manager.increment).toHaveBeenCalledWith(
        User,
        { id: 7 },
        "credits",
        2,
      );
      const gone = setup(null);
      await service.refundCharge(7, "ref");
      expect(gone.manager.increment).not.toHaveBeenCalled();
    });
  });

  it("observes role revocation invalidated by another replica immediately", async () => {
    const user = { id: 7, email: "user@example.com", role: Role.ADMIN };
    repository.findOne.mockResolvedValueOnce(user);
    expect(await service.findAuthUserById(7)).toEqual(user);
    expect(await service.findAuthUserById(7)).toEqual(user);
    expect(repository.findOne).toHaveBeenCalledTimes(1);

    await otherReplica.invalidateUserCache(7);
    const updated = { ...user, role: Role.USER };
    repository.findOne.mockResolvedValueOnce(updated);
    expect(await service.findAuthUserById(7)).toEqual(updated);
    expect(repository.findOne).toHaveBeenCalledTimes(2);
    expect(redisCache.get).toHaveBeenCalledTimes(3);
  });

  it("invalidates shared authorization data when another replica saves a user", async () => {
    const user = Object.assign(new User(), {
      id: 7,
      email: "user@example.com",
      role: Role.ADMIN,
    });
    repository.findOne.mockResolvedValueOnce(user);
    await service.findAuthUserById(7);
    user.role = Role.USER;
    repository.save.mockResolvedValueOnce(user);
    await otherReplica.save(user);
    repository.findOne.mockResolvedValueOnce(user);

    expect((await service.findAuthUserById(7))?.role).toBe(Role.USER);
    expect(repository.findOne).toHaveBeenCalledTimes(2);
    expect(redisCache.del).toHaveBeenCalledWith(
      "user_profile:7",
      "user_auth:7",
    );
  });

  it("returns null after a cached user is deleted on another replica", async () => {
    repository.findOne.mockResolvedValueOnce({
      id: 7,
      email: "user@example.com",
      role: Role.USER,
    });
    await service.findAuthUserById(7);
    await otherReplica.invalidateUserCache(7);
    repository.findOne.mockResolvedValueOnce(null);

    expect(await service.findAuthUserById(7)).toBeNull();
    expect(repository.findOne).toHaveBeenLastCalledWith({
      where: { id: 7 },
      select: ["id", "email", "role"],
    });
  });
});
