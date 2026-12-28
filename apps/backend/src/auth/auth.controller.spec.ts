import { Test, TestingModule } from "@nestjs/testing";
import { AuthController } from "./auth.controller";

import { AuthService } from "./auth.service";
import { ConfigService } from "@nestjs/config";

describe("AuthController", () => {
  let controller: AuthController;
  const auth = {
    verifyEmail: jest.fn(),
    login: jest.fn(),
    issueOAuthExchangeCode: jest.fn(async () => ({
      code: "one-time-code-123",
      browser: "browser-key",
    })),
    exchangeOAuthCode: jest.fn(),
  };
  const originalFrontend = process.env.FRONTEND_URL;
  afterEach(() => {
    jest.clearAllMocks();
    if (originalFrontend === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = originalFrontend;
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });
  it.each(["google", "facebook"])(
    "returns %s result to Next without issuing a second token",
    async (provider) => {
      process.env.FRONTEND_URL = "http://localhost:3001";
      const redirect = jest.fn();
      const header = jest.fn();
      const req = {
        user: { access_token: "valid+token&value", user: { id: 7 } },
      };
      if (provider === "google")
        await controller.googleAuthRedirect(req, { redirect, header });
      else await controller.facebookLoginCallback(req, { redirect, header });
      const result = new URL(redirect.mock.calls[0][0]);
      expect(result.origin).toBe("http://localhost:3001");
      expect(result.pathname).toBe("/sign-in");
      expect(result.searchParams.get("code")).toBe("one-time-code-123");
      expect(result.hash).toBe("");
      expect(result.href).not.toContain("browser-key");
      expect(header.mock.calls[0][1][1]).toMatch(
        /^gx_exchange=browser-key; Path=\/; HttpOnly; SameSite=Lax/,
      );
      expect(redirect.mock.calls[0][1]).toBe(302);
      expect(auth.issueOAuthExchangeCode).toHaveBeenCalledWith(req.user);
      expect(auth.login).not.toHaveBeenCalled();
    },
  );
  it("opens the password page from the email link and signs nobody in", () => {
    process.env.FRONTEND_URL = "http://localhost:3001";
    const redirect = jest.fn();
    controller.verify("verification-token", { redirect });
    expect(redirect).toHaveBeenCalledWith(
      "http://localhost:3001/sign-in?mode=verify&token=verification-token",
      302,
    );
    expect(auth.verifyEmail).not.toHaveBeenCalled();
    expect(auth.issueOAuthExchangeCode).not.toHaveBeenCalled();
  });
});
