import { type INestApplication, RequestMethod } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { AuthGuard } from "@nestjs/passport";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { AdminController } from "../admin/admin.controller";
import { AuditController } from "../audit/audit.controller";
import { IdempotencyInterceptor } from "../common/interceptors/idempotency.interceptor";
import { InsightsController } from "../metrics/insights.controller";
import { StaffSupportController } from "../support/staff-support.controller";
import { StaffAccess } from "./staff-access.service";
import { StaffController } from "./staff.controller";
import { STAFF_ROLES, type StaffRole } from "./staff-roles";

const everyone = STAFF_ROLES;
const team: StaffRole[] = ["owner", "admin"];
const analysts: StaffRole[] = [...team, "analyst"];
const money: StaffRole[] = [...team, "finance"];
const helpers: StaffRole[] = [...team, "support"];

const ALLOWED: Record<string, readonly StaffRole[]> = {
  "GET staff-api/session": everyone,
  "POST staff-api/portal-link": everyone,
  "POST staff-api/second-step/setup": everyone,
  "POST staff-api/second-step/confirm": everyone,
  "POST staff-api/second-step/enter": everyone,
  "POST staff-api/second-step/recovery-codes": everyone,
  "GET staff-api/team": team,
  "POST staff-api/team": team,
  "PATCH staff-api/team/:userId": team,
  "DELETE staff-api/team/:userId": team,
  "POST staff-api/team/:userId/suspend": team,
  "POST staff-api/team/:userId/restore": team,
  "POST staff-api/team/:userId/reset-second-step": team,
  "GET staff-api/search": everyone,
  "GET staff-api/users": helpers,
  "GET staff-api/contacts": money,
  "GET staff-api/users/:id": helpers,
  "POST staff-api/users/:id/block": team,
  "POST staff-api/users/:id/unblock": team,
  "POST staff-api/users/:id/sign-out": team,
  "POST staff-api/add-credits": [...team, "finance", "support"],
  "GET staff-api/transactions": money,
  "GET staff-api/transactions/export": money,
  "GET staff-api/transactions/:id/payment-events": money,
  "GET staff-api/transactions/:id/invoice": money,
  "GET staff-api/invoices/audit": money,
  "POST staff-api/approve-transaction": money,
  "POST staff-api/decline-transaction": money,
  "GET staff-api/attention": analysts,
  "GET staff-api/system": team,
  "POST staff-api/alerts/test": team,
  "PUT staff-api/spend-limits": ["owner"],
  "GET staff-api/audit-logs": team,
  "GET staff-api/audit-logs/export": team,
  "GET staff-api/audit-logs/:id": team,
  "GET staff-api/metrics/overview": analysts,
  "GET staff-api/metrics/growth": analysts,
  "GET staff-api/metrics/ai": analysts,
  "GET staff-api/metrics/revenue": [...team, "finance", "analyst"],
  "GET staff-api/metrics/prices": [...team, "finance", "analyst"],
  "GET staff-api/metrics/prices/watch": [...team, "finance", "analyst"],
  "POST staff-api/metrics/prices/watch": [...team, "finance", "analyst"],
  "GET staff-api/metrics/board": [...team, "investor"],
  "GET staff-api/metrics/revenue/export": [...team, "finance", "analyst"],
  "GET staff-api/metrics/:report/export": analysts,
  "GET staff-api/tickets": helpers,
  "GET staff-api/tickets/files/:id": helpers,
  "GET staff-api/tickets/:id": helpers,
  "POST staff-api/tickets/:id/messages": helpers,
  "PATCH staff-api/tickets/:id": helpers,
};

const WITHOUT_CODE = new Set([
  "GET staff-api/session",
  "POST staff-api/portal-link",
  "POST staff-api/second-step/setup",
  "POST staff-api/second-step/confirm",
  "POST staff-api/second-step/enter",
]);

const FRESH_CODE = new Set([
  "POST staff-api/second-step/recovery-codes",
  "POST staff-api/team",
  "PATCH staff-api/team/:userId",
  "DELETE staff-api/team/:userId",
  "POST staff-api/team/:userId/suspend",
  "POST staff-api/team/:userId/restore",
  "POST staff-api/team/:userId/reset-second-step",
  "POST staff-api/users/:id/block",
  "POST staff-api/users/:id/unblock",
  "POST staff-api/users/:id/sign-out",
  "POST staff-api/add-credits",
  "GET staff-api/transactions/export",
  "POST staff-api/approve-transaction",
  "POST staff-api/decline-transaction",
  "PUT staff-api/spend-limits",
  "GET staff-api/audit-logs/export",
  "GET staff-api/metrics/revenue/export",
  "GET staff-api/metrics/:report/export",
]);

const controllers = [
  StaffController,
  AdminController,
  AuditController,
  InsightsController,
  StaffSupportController,
];

function routes() {
  return controllers.flatMap((controller) => {
    const base = [
      Reflect.getMetadata(PATH_METADATA, controller) as string | string[],
    ].flat()[0];
    const prototype = controller.prototype as unknown as Record<
      string,
      () => unknown
    >;
    return Object.getOwnPropertyNames(prototype).flatMap((name) => {
      const handler = prototype[name];
      const path = Reflect.getMetadata(PATH_METADATA, handler) as
        string | undefined;
      if (path === undefined || name === "constructor") return [];
      const method =
        RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
      return [`${method} ${[base, path].join("/").replace(/\/+$/, "")}`];
    });
  });
}

const anything = () => {
  const answer: unknown = new Proxy(() => Promise.resolve({}), {
    get: (_target, name) => (name === "then" ? undefined : answer),
  });
  return answer as object;
};

describe("Staff API permissions", () => {
  let app: NestFastifyApplication & INestApplication;
  let pass: { fresh: boolean } | null = { fresh: true };
  let status = "active";

  beforeAll(async () => {
    const access = {
      member: async (userId: number) =>
        STAFF_ROLES[userId - 1]
          ? { userId, role: STAFF_ROLES[userId - 1], status, accessVersion: 1 }
          : null,
      pass: async () => pass,
    };
    const module = await Test.createTestingModule({
      controllers,
      providers: [{ provide: StaffAccess, useValue: access }],
    })
      .useMocker(anything)
      .overrideGuard(AuthGuard("jwt"))
      .useValue({
        canActivate: (context: {
          switchToHttp(): { getRequest(): Record<string, unknown> };
        }) => {
          const request = context.switchToHttp().getRequest();
          const headers = request.headers as Record<string, string>;
          request.user = {
            id: Number(headers["x-user"]),
            sessionId: "session",
          };
          return true;
        },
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
  afterAll(() => app.close());
  beforeEach(() => {
    pass = { fresh: true };
    status = "active";
  });

  const call = async (route: string, userId: number) => {
    const [method, path] = route.split(" ");
    const response = await app.inject({
      method: method as "GET",
      url: `/${path
        .replace(
          "staff-api/tickets/files/:id",
          "staff-api/tickets/files/6f1c1b1e-5b0a-4c57-9d6a-0f3f1f0f7a11",
        )
        .replace(/:report/, "growth")
        .replace(/:\w+/g, "5")}`,
      headers: { "x-user": String(userId) },
      ...(method === "GET" ? {} : { payload: {} }),
    });
    return response.statusCode;
  };

  it("lists every endpoint in the matrix", () => {
    expect(routes().sort()).toEqual(Object.keys(ALLOWED).sort());
  });

  it.each(Object.entries(ALLOWED))(
    "%s answers only the listed roles",
    async (route, roles) => {
      for (const [index, role] of STAFF_ROLES.entries()) {
        const code = await call(route, index + 1);
        expect(`${role} ${code === 403 ? "refused" : "let in"}`).toBe(
          `${role} ${roles.includes(role) ? "let in" : "refused"}`,
        );
        expect([404, 428]).not.toContain(code);
      }
      expect(await call(route, 99)).toBe(404);
    },
  );

  it("asks for the second step everywhere except on its own screens", async () => {
    pass = null;
    for (const route of Object.keys(ALLOWED))
      expect(`${route} ${(await call(route, 1)) === 428}`).toBe(
        `${route} ${!WITHOUT_CODE.has(route)}`,
      );
  });

  it("asks for a fresh code before sensitive actions", async () => {
    pass = { fresh: false };
    for (const route of Object.keys(ALLOWED))
      expect(`${route} ${(await call(route, 1)) === 428}`).toBe(
        `${route} ${FRESH_CODE.has(route)}`,
      );
  });

  it("hides the portal from suspended members", async () => {
    status = "suspended";
    for (const route of Object.keys(ALLOWED))
      expect(await call(route, 1)).toBe(404);
  });
});
