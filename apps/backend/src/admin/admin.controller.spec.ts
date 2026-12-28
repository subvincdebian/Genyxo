import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { AuditService } from "../audit/audit.service";
import { AlertsService } from "../alerts/alerts.service";
import { JwtStrategy } from "../auth/jwt.strategy";
import { IdempotencyInterceptor } from "../common/interceptors/idempotency.interceptor";
import { InvoicesService } from "../invoices/invoices.service";
import { AiUsageService } from "../metrics/ai-usage.service";
import { PaymentService } from "../payment/payment.service";
import { StaffAccess } from "../staff/staff-access.service";
import { Role } from "../users/role.enum";
import { UsersService } from "../users/users.service";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";
import { SystemService } from "./system.service";

describe("Admin API sign-in", () => {
  let app: NestFastifyApplication;
  let elevated = true;
  const secret = "isolated-regression-test-secret";
  const jwt = new JwtService({ secret });
  const paths = ["staff-api/users", "are-you-sure-you-want-to-admin/users"];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [PassportModule],
      controllers: [AdminController],
      providers: [
        JwtStrategy,
        { provide: ConfigService, useValue: { get: () => secret } },
        {
          provide: UsersService,
          useValue: {
            trackSession: async () => "fixture-session",
            verifySession: async () => "fixture-session",
            getSessionVersion: async () => 0,
            currentRole: async () => Role.ADMIN,
            findAuthUserById: async (id: number) => ({
              id,
              email: "fixture@example.test",
              role: Role.ADMIN,
            }),
          },
        },
        {
          provide: StaffAccess,
          useValue: {
            member: async (userId: number) =>
              userId === 1
                ? { userId, role: "admin", status: "active", accessVersion: 1 }
                : null,
            pass: async () => (elevated ? { fresh: true } : null),
          },
        },
        {
          provide: AdminService,
          useValue: { getAllUsers: () => ({ data: [], meta: { total: 0 } }) },
        },
        ...[
          PaymentService,
          InvoicesService,
          AlertsService,
          SystemService,
          AiUsageService,
          AuditService,
        ].map((provide) => ({ provide, useValue: {} })),
      ],
    })
      .overrideInterceptor(IdempotencyInterceptor)
      .useValue({
        intercept: (_context: unknown, next: { handle(): unknown }) =>
          next.handle(),
      })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(() => app?.close());
  beforeEach(() => {
    elevated = true;
  });

  const get = (path: string, sub?: number) =>
    app.inject({
      method: "GET",
      url: `/${path}`,
      headers: sub
        ? {
            authorization: `Bearer ${jwt.sign({ sub, email: "fixture@example.test", role: Role.ADMIN })}`,
          }
        : {},
    });

  it.each(paths)("needs a session at %s", async (path) => {
    expect((await get(path)).statusCode).toBe(401);
  });

  it.each(paths)(
    "answers 404 at %s to an account that is not on the team, whatever its role says",
    async (path) => {
      expect((await get(path, 2)).statusCode).toBe(404);
    },
  );

  it.each(paths)("answers a member at %s after the code", async (path) => {
    elevated = false;
    expect((await get(path, 1)).statusCode).toBe(428);
    elevated = true;
    const response = await get(path, 1);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
  });
});
