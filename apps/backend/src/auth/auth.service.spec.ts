import { Test, TestingModule } from "@nestjs/testing";
import { AuthService } from "./auth.service";
import { requestDevice } from "./device";

import { UsersService } from "../users/users.service";
import { JwtService } from "@nestjs/jwt";
import { EmailService } from "../email/email.service";
import { createHash } from "crypto";
import * as bcrypt from "bcrypt";

describe("AuthService", () => {
  let service: AuthService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: EmailService, useValue: {} },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("does not finish registration before verification delivery settles", async () => {
    let finish!: () => void;
    const users = {
      findRegistrationConflict: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ email: "test@example.com" }),
    };
    const email = {
      sendVerificationEmail: jest.fn().mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    };
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: users },
        { provide: JwtService, useValue: {} },
        { provide: EmailService, useValue: email },
      ],
    }).compile();
    let completed = false;
    const registration = module
      .get(AuthService)
      .register({
        email: "test@example.com",
        password: "test-password",
        name: "Test",
      })
      .then(() => {
        completed = true;
      });
    // Wait until the mocked transport has started, without timing assumptions.
    for (
      let i = 0;
      i < 5 && !email.sendVerificationEmail.mock.calls.length;
      i++
    ) {
      await Promise.resolve();
    }
    expect(email.sendVerificationEmail).toHaveBeenCalled();
    expect(completed).toBe(false);
    finish();
    await registration;
    expect(completed).toBe(true);
  });

  it("reports that the account exists when verification delivery fails", async () => {
    const users = {
      findRegistrationConflict: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 7, email: "test@example.com" }),
    };
    const email = {
      sendVerificationEmail: jest
        .fn()
        .mockRejectedValue(new Error("SMTP offline")),
    };
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: users },
        { provide: JwtService, useValue: {} },
        { provide: EmailService, useValue: email },
      ],
    }).compile();
    await expect(
      module.get(AuthService).register({
        name: "Test User",
        email: "test@example.com",
        password: "long-password",
      }),
    ).rejects.toThrow(
      "Account created, but the verification email could not be sent",
    );
    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Test User",
        email: "test@example.com",
        isEmailVerified: false,
      }),
    );
    expect(email.sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it("verifies a saved account once and permits login with its password", async () => {
    const rawToken = "verification-secret";
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const account: {
      id: number;
      email: string;
      name: string;
      password: string;
      role: string;
      credits: number;
      isEmailVerified: boolean;
      verificationToken: string | null;
      verificationExpires: Date | null;
    } = {
      id: 7,
      email: "test@example.com",
      name: "Test User",
      password: await bcrypt.hash("valid-password", 10),
      role: "user",
      credits: 0,
      isEmailVerified: false,
      verificationToken: tokenHash,
      verificationExpires: new Date(Date.now() + 60000),
    };
    const users = {
      findByVerificationToken: jest
        .fn()
        .mockImplementation(async (token) =>
          token === account.verificationToken ? account : null,
        ),
      findOneByEmail: jest.fn().mockResolvedValue(account),
      knowsDevice: jest.fn().mockResolvedValue(false),
      getSessionVersion: jest.fn().mockResolvedValue(0),
      registerSession: jest.fn().mockResolvedValue("session-1"),
      verifyEmailWithToken: jest.fn().mockImplementation(async (h) => {
        if (account.verificationToken !== h) return null;
        account.isEmailVerified = true;
        account.verificationToken = null;
        account.verificationExpires = null;
        return account;
      }),
      save: jest.fn().mockImplementation(async (value) => value),
    };
    const jwt = { sign: jest.fn().mockReturnValue("signed-token") };
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: users },
        { provide: JwtService, useValue: jwt },
        { provide: EmailService, useValue: {} },
      ],
    }).compile();
    const auth = module.get(AuthService);
    await expect(
      auth.validateUser(account.email, "valid-password"),
    ).rejects.toThrow("Please verify your email first.");
    await expect(
      auth.verifyEmail(rawToken, "someone-elses-password"),
    ).rejects.toThrow("Invalid credentials");
    expect(account.isEmailVerified).toBe(false);
    const verified = await auth.verifyEmail(rawToken, "valid-password");
    expect(verified.access_token).toBe("signed-token");
    expect(account.verificationToken).toBeNull();
    expect(account.verificationExpires).toBeNull();
    expect(users.verifyEmailWithToken).toHaveBeenCalledTimes(1);
    expect(
      await auth.validateUser(account.email, "valid-password"),
    ).toMatchObject({
      id: 7,
      email: "test@example.com",
      name: "Test User",
    });
    expect(await auth.validateUser(account.email, "wrong-password")).toBeNull();
  });

  it("uses a one-time hashed reset token and saves a new password", async () => {
    const token = "reset-secret";
    const hash = createHash("sha256").update(token).digest("hex");
    const account: {
      id: number;
      email: string;
      resetPasswordToken: string | null;
      resetPasswordExpires: Date | null;
      password: string;
    } = {
      id: 7,
      email: "test@example.com",
      resetPasswordToken: hash,
      resetPasswordExpires: new Date(Date.now() + 60000),
      password: "old-hash",
    };
    const users = {
      resetPasswordWithToken: jest
        .fn()
        .mockImplementation(async (h, pwdHash) => {
          if (account.resetPasswordToken !== h) return null;
          account.resetPasswordToken = null;
          account.resetPasswordExpires = null;
          account.password = pwdHash;
          return account;
        }),
    };
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: users },
        { provide: JwtService, useValue: {} },
        { provide: EmailService, useValue: {} },
      ],
    }).compile();
    await module.get(AuthService).resetPassword(token, "new-long-password");
    expect(users.resetPasswordWithToken).toHaveBeenCalledWith(
      hash,
      expect.any(String),
    );
    expect(account.resetPasswordToken).toBeNull();
    expect(account.resetPasswordExpires).toBeNull();
    expect(account.password).not.toBe("old-hash");
  });

  describe("with shared storage", () => {
    const person = async (extra: Record<string, unknown> = {}) => ({
      id: 7,
      email: "test@example.com",
      name: "Test",
      role: "user",
      password: await bcrypt.hash("valid-password", 4),
      isEmailVerified: true,
      ...extra,
    });
    const setup = (users: Record<string, unknown>, email = {}) => {
      const store = new Map<string, any>();
      const cache = {
        get: async (key: string) => store.get(key) ?? null,
        set: async (key: string, value: unknown) => void store.set(key, value),
        del: async (key: string) => void store.delete(key),
        take: async (key: string) => {
          const value = store.get(key) ?? null;
          store.delete(key);
          return value;
        },
        count: async (key: string) => {
          store.set(key, (store.get(key) ?? 0) + 1);
          return store.get(key);
        },
      };
      const jwt = { sign: () => "token" };
      return new AuthService(
        { getSessionVersion: async () => 0, ...users } as any,
        jwt as any,
        email as any,
        undefined,
        undefined,
        undefined,
        undefined,
        cache as any,
      );
    };
    const device = (id: string) => ({
      headers: {
        cookie: `genyxo_device=${id}0000000-0000-4000-8000-000000000000`,
      },
    });

    it("stops guessing one account from any address but lets the owner in", async () => {
      const own = requestDevice(device("a"));
      const auth = setup({
        findOneByEmail: async () => person(),
        knowsDevice: async (_id: number, id?: string) => id === own,
      });
      for (let i = 0; i < 10; i++)
        expect(await auth.validateUser("test@example.com", "wrong")).toBeNull();
      await expect(
        auth.validateUser("Test@example.com", "valid-password", device("b")),
      ).rejects.toThrow("Too many attempts");
      expect(
        await auth.validateUser(
          "test@example.com",
          "valid-password",
          device("a"),
        ),
      ).toMatchObject({ id: 7 });
    }, 60_000);

    it("counts unknown addresses the same way", async () => {
      const auth = setup({ findOneByEmail: async () => null });
      for (let i = 0; i < 10; i++)
        expect(await auth.validateUser("none@example.com", "x")).toBeNull();
      await expect(auth.validateUser("none@example.com", "x")).rejects.toThrow(
        "Too many attempts",
      );
    }, 60_000);

    it("exchanges a code once and only in the browser that signed in", async () => {
      const auth = setup({});
      const result = { access_token: "t", user: { id: 7 } };
      const first = await auth.issueOAuthExchangeCode(result);
      await expect(auth.exchangeOAuthCode(first.code, null)).rejects.toThrow();
      await expect(
        auth.exchangeOAuthCode(first.code, "another-browser"),
      ).rejects.toThrow();
      const second = await auth.issueOAuthExchangeCode(result);
      expect(await auth.exchangeOAuthCode(second.code, second.browser)).toEqual(
        result,
      );
      await expect(
        auth.exchangeOAuthCode(second.code, second.browser),
      ).rejects.toThrow();
    });

    it("gives an unconfirmed address to the person Google confirms", async () => {
      const claimUnverified = jest.fn().mockResolvedValue(true);
      const auth = setup({
        findByOAuthId: async () => null,
        findOneByEmail: async () => person({ isEmailVerified: false }),
        claimUnverified,
      });
      const profile = {
        id: "g1",
        email: "test@example.com",
        emailVerified: true,
        firstName: "Real",
        lastName: "Owner",
      };
      expect(await auth.validateOAuthLogin(profile, "google")).toMatchObject({
        user: { id: 7 },
      });
      expect(claimUnverified).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ googleId: "g1", password: null }),
      );
    });

    it("answers a taken address like a new one and writes to its owner", async () => {
      const email = { sendAccountExists: jest.fn() };
      const create = jest.fn();
      const auth = setup(
        {
          findRegistrationConflict: async () => person({ googleId: "g" }),
          create,
        },
        email,
      );
      const answer = await auth.register({
        email: "test@example.com",
        password: "long-password",
        name: "Test",
      });
      expect(answer.message).toMatch("Please check your email");
      expect(email.sendAccountExists).toHaveBeenCalledWith("test@example.com");
      expect(create).not.toHaveBeenCalled();
    });

    it("asks an administrator for an emailed code on a new device", async () => {
      let sent = "";
      const auth = setup(
        { knowsDevice: async () => false },
        { sendSignInCode: async (_to: string, code: string) => (sent = code) },
      );
      const admin = await person({ role: "admin" });
      await expect(auth.confirmNewDevice(admin, undefined)).rejects.toThrow(
        "Enter the code",
      );
      const wrong = sent === "000000" ? "000001" : "000000";
      await expect(auth.confirmNewDevice(admin, wrong)).rejects.toThrow(
        "wrong or has expired",
      );
      await expect(auth.confirmNewDevice(admin, sent)).resolves.toBeUndefined();
      await expect(auth.confirmNewDevice(admin, sent)).rejects.toThrow();
      await auth.confirmNewDevice(await person(), undefined);
    });
  });
});
