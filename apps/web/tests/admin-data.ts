import type { Page } from "@playwright/test";
import type { StaffRole } from "../src/fsd/features/admin/model/types";
import { adminSession, authenticate, mockApi } from "./fixtures";

const STAFF_PERMISSIONS = [
  "metrics.read",
  "metrics.export",
  "revenue.read",
  "prices.read",
  "board.read",
  "users.read",
  "users.contacts",
  "users.manage",
  "credits.give",
  "payments.read",
  "payments.decide",
  "payments.export",
  "tickets.read",
  "tickets.write",
  "audit.read",
  "audit.export",
  "team.read",
  "team.manage",
  "system.read",
  "system.manage",
  "spend.manage",
] as const;
const GRANTS: Readonly<Record<StaffRole, readonly string[]>> = {
  owner: STAFF_PERMISSIONS,
  admin: STAFF_PERMISSIONS.filter((name) => name !== "spend.manage"),
  finance: [
    "revenue.read",
    "prices.read",
    "users.contacts",
    "credits.give",
    "payments.read",
    "payments.decide",
    "payments.export",
  ],
  support: ["users.read", "credits.give", "tickets.read", "tickets.write"],
  analyst: ["metrics.read", "metrics.export", "revenue.read", "prices.read"],
  investor: ["board.read"],
};

const permissionsOf = (role: StaffRole) => GRANTS[role];

const DAY = 86_400_000;
const START = Date.parse("2026-12-01T00:00:00Z");
const days = Array.from({ length: 28 }, (_, index) =>
  new Date(START + index * DAY).toISOString().slice(0, 10),
);
const wave = (base: number, swing: number) =>
  days.map((_, index) =>
    Math.round(base + index * swing * 0.4 + Math.sin(index / 1.4) * swing),
  );
const at = "2026-12-28T09:30:00.000Z";
const pair = (value: number, previous: number | null = value * 0.9) => ({
  value,
  previous,
});
const report = {
  period: {
    from: days[0],
    to: days[27],
    days: 28,
    previousFrom: "2026-11-03",
    previousTo: "2026-11-30",
  },
  updatedAt: at,
  since: { activity: "2026-11-20", aiCost: "2026-12-05" },
};
const totals = {
  dau: pair(412, 380),
  wau: pair(1_204, 1_150),
  mau: pair(3_480, 3_520),
  stickiness: pair(0.118, 0.108),
  newUsers: pair(864, 790),
  activation: pair(0.41, 0.44),
  referred: pair(58, 0),
  messages: pair(18_420, 17_100),
  chats: pair(4_310, 4_310),
  revenue: pair(2_640.5, 2_210),
  refunds: pair(24, 0),
  net: pair(2_616.5, 2_210),
  orders: pair(143, 121),
  payingUsers: pair(118, 104),
  conversion: pair(0.034, 0.031),
  averageOrder: pair(18.46, 18.26),
  arpu: pair(0.75, 0.63),
  arppu: pair(22.17, 21.25),
  repeatOrders: pair(38, 30),
  repeatShare: pair(0.266, 0.248),
  aiCost: pair(412.2, null),
  margin: pair(0.842, null),
  creditsSold: pair(182_000, 160_000),
  creditsSpent: pair(121_400, 118_000),
  creditsGiven: pair(3_200, 1_000),
  creditsLeft: pair(904_120, null),
  openTickets: pair(6, null),
  errorShare: pair(0.012, 0.018),
  firstTokenMs: pair(860, 910),
  answerCost: pair(0.0224, 0.025),
};
const cohorts = [0, 1, 2, 3, 4, 5].map((index) => ({
  week: new Date(START - (5 - index) * 7 * DAY).toISOString().slice(0, 10),
  size: index === 5 ? null : 180 + index * 14,
  weeks: Array.from({ length: 8 }, (_, week) =>
    week > 5 - index ? null : week === 0 ? 1 : 0.46 - week * 0.05,
  ),
}));
const spend = { serviceUsd: 50, accountUsd: 5, todayUsd: 41.2 };
const person = (id: number) => ({
  id,
  email: `person${id}@example.test`,
  name: id % 3 ? `Person ${id}` : null,
});
const list = <Row,>(data: Row[]) => ({
  data,
  meta: { total: 61, page: 1, lastPage: 3 },
});
const payment = (id: number, status: string) => ({
  id,
  amount: 19.99,
  creditsAmount: 2000,
  status,
  type: "PURCHASE",
  provider: "NOWPAYMENTS",
  createdAt: at,
  userId: id,
  description: null,
  user: person(id),
});
const ticket = (id: number, status: string, priority: string) => ({
  id,
  subject: `Question about invoice ${id}`,
  status,
  priority,
  assigneeId: id % 2 ? 7 : null,
  assigneeName: id % 2 ? "Visual User" : null,
  createdAt: at,
  updatedAt: at,
  userId: id,
  user: person(id),
});

const answers: Record<string, unknown> = {
  "metrics/overview": {
    ...report,
    totals,
    days,
    series: {
      dau: wave(300, 24),
      wau: wave(900, 40),
      mau: wave(3_100, 60),
      newUsers: wave(24, 6),
      net: wave(80, 20),
      aiCost: wave(12, 3),
    },
  },
  "metrics/growth": {
    ...report,
    totals,
    days,
    series: {
      newUsers: wave(24, 6),
      activated: wave(10, 3),
      referred: wave(2, 1),
      web: wave(260, 20),
      desktop: wave(90, 9),
      api: wave(20, 4),
    },
    cohorts,
    funnel: [
      { event: "landing_view", label: null, count: 9_400 },
      { event: "cta_click", label: null, count: 2_100 },
      { event: "signup_started", label: null, count: 1_300 },
      { event: "signup_completed", label: null, count: 864 },
    ],
    referrals: { invited: 212, bought: 31 },
  },
  "metrics/revenue": {
    ...report,
    totals,
    days,
    series: {
      revenue: wave(90, 20),
      refunds: wave(1, 1),
      net: wave(80, 20),
      orders: wave(5, 2),
      aiCost: wave(12, 3),
      creditsSold: wave(6_000, 900),
      creditsSpent: wave(4_000, 500),
      creditsGiven: wave(100, 50),
    },
    packs: [
      { name: "Plus", revenue: 1_400, orders: 70 },
      { name: "Start", revenue: 700, orders: 60 },
    ],
    providers: [{ name: "NOWPAYMENTS", revenue: 2_100 }],
  },
  "metrics/prices/watch": {
    report: {
      at,
      checked: 31,
      findings: [
        { kind: "gone", model: "vendor/old-model", credits: 20 },
        {
          kind: "dearer",
          model: "vendor/large-model-with-a-long-name-5.6",
          ours: { input: 4, output: 20 },
          now: { input: 5, output: 25 },
          credits: 75,
          advised: 95,
        },
        {
          kind: "newer",
          model: "vendor/flash-6",
          replaces: "vendor/flash-5",
          now: { input: 0.084, output: 0.24 },
          advised: 5,
          score: 61,
        },
      ],
    },
  },
  "metrics/prices": {
    ...report,
    creditPrice: 0.01,
    packs: [
      {
        id: 1,
        name: "Start",
        price: 9.99,
        credits: 750,
        creditPrice: 0.01332,
        orders: 60,
        revenue: 700,
      },
    ],
    models: [
      {
        id: "gemini-3-flash",
        type: "text",
        credits: 2,
        answers: 4_100,
        cost: 0.004,
        margin: 0.8,
      },
      {
        id: "open/free-model",
        type: "text",
        credits: 0,
        answers: 900,
        cost: 0,
        margin: null,
      },
    ],
  },
  "metrics/ai": {
    ...report,
    totals,
    days,
    series: {
      messages: wave(600, 60),
      chats: wave(140, 14),
      aiCost: wave(12, 3),
    },
    share: [
      { name: "gemini-3-flash", value: 4_100 },
      { name: "gpt-5", value: 1_300 },
    ],
    models: [
      {
        model: "gemini-3-flash",
        kind: "text",
        answers: 4_100,
        errors: 12,
        inputTokens: 8_200_000,
        outputTokens: 2_100_000,
        cachedTokens: 420_000,
        firstTokenMs: 720,
        cost: 91.2,
      },
    ],
    failures: [
      { model: "google/gemini-3.5-flash-lite", reason: "day_limit", total: 41 },
      { model: "groq/openai/gpt-oss-120b", reason: "minute_limit", total: 12 },
    ],
    media: [
      { kind: "image", total: 320, failed: 4 },
      { kind: "video", total: 21, failed: 0 },
    ],
    spend,
  },
  "metrics/board": {
    ...report,
    totals,
    days,
    series: {
      mau: wave(3_100, 60),
      newUsers: cohorts.map(({ week }, index) => ({
        week,
        value: index === 0 ? null : 180 + index * 9,
      })),
      net: cohorts.map(({ week }, index) => ({ week, value: 400 + index * 50 })),
    },
    cohorts,
  },
  attention: {
    stuckPayments: 2,
    oldTickets: 1,
    failedJobs: 0,
    failedSteps: 0,
    priceChanges: 2,
    spendShare: 0.82,
  },
  users: list(
    [11, 12, 13, 14, 15, 16].map((id) => ({
      ...person(id),
      verified: id !== 13,
      credits: id * 120,
      createdAt: id === 14 ? null : at,
      blocked: id === 12,
    })),
  ),
  contacts: list([11, 12, 13].map(person)),
  "users/11": {
    ...person(11),
    verified: true,
    credits: 1_320,
    createdAt: at,
    blockedAt: null,
    lastActiveDay: "2026-12-27",
    staff: false,
    sessions: 2,
    chats: 34,
    tickets: [
      { id: 5, subject: "Question about invoice 5", status: "OPEN", createdAt: at },
    ],
    gifts: [
      { id: 1, creditsAmount: 200, description: null, createdAt: at },
    ],
    payments: { orders: 2, amount: 39.98, recent: [payment(41, "APPROVED")] },
    giftLimit: { each: 500, day: 2_000 },
  },
  transactions: list([
    payment(41, "APPROVED"),
    payment(42, "WAITING"),
    payment(43, "DECLINED"),
    payment(44, "PARTIALLY_PAID"),
  ]),
  "transactions/42/payment-events": [
    {
      id: 1,
      source: "IPN",
      outcome: "UNCHANGED",
      paymentStatus: "waiting",
      creditsAdded: 0,
      note: null,
      createdAt: at,
    },
  ],
  tickets: list([
    ticket(5, "OPEN", "HIGH"),
    ticket(6, "IN_PROGRESS", "MEDIUM"),
    ticket(7, "CLOSED", "LOW"),
  ]),
  "tickets/5": {
    ...ticket(5, "OPEN", "HIGH"),
    messages: [
      {
        id: 1,
        author: "user",
        authorName: null,
        body: "The invoice has a wrong address.\nCan you change it?",
        createdAt: at,
        files: [
          {
            id: "0b8f4a3e-2f0e-4d2c-9a57-0c6a3f1b2c3d",
            name: "invoice.pdf",
            mimeType: "application/pdf",
            size: 2_000,
          },
        ],
      },
      {
        id: 2,
        author: "staff",
        authorName: "Visual User",
        body: "Yes. Send us the right one.",
        createdAt: at,
        files: [],
      },
    ],
    assignees: [
      { id: 7, name: "Visual User" },
      { id: 8, name: "Second Person" },
    ],
  },
  team: {
    items: [
      {
        id: 1,
        userId: 7,
        role: "owner",
        status: "active",
        name: "Visual User",
        email: "visual@example.test",
        secondStep: true,
        createdAt: at,
        lastSeenAt: at,
      },
      {
        id: 2,
        userId: 8,
        role: "investor",
        status: "suspended",
        name: "Second Person",
        email: "second@example.test",
        secondStep: false,
        createdAt: at,
        lastSeenAt: null,
      },
    ],
  },
  "audit-logs": {
    items: [
      {
        id: "9",
        actorId: 7,
        userId: 11,
        action: "CREDITS_MANUAL_ADD",
        resource: "users",
        resourceId: "11",
        oldValues: { credits: 1_120 },
        newValues: { credits: 1_320 },
        ipAddress: "203.0.113.7",
        status: "SUCCESS",
        createdAt: at,
      },
      {
        id: "8",
        actorId: null,
        userId: null,
        action: "STAFF_CODE_REJECTED",
        resource: "staff",
        resourceId: null,
        oldValues: null,
        newValues: null,
        ipAddress: null,
        status: "FAILURE",
        createdAt: at,
      },
    ],
    total: 2,
    page: 1,
    totalPages: 1,
    people: { "7": "visual@example.test", "11": "person11@example.test" },
  },
  system: {
    database: true,
    cache: true,
    queue: { ok: true, waiting: 1, active: 0, delayed: 0, failed: 2, workers: 1 },
    maintenance: {
      at,
      steps: [
        { name: "accounts", ok: true, count: 0 },
        { name: "invoices", ok: true, count: 3 },
        { name: "audit", ok: true, count: 0 },
        { name: "metrics", ok: false, count: null },
        { name: "activity", ok: true, count: null },
      ],
    },
    alerts: { telegram: true, email: true, sentry: false },
    features: [
      { name: "payments", on: true },
      { name: "cardPayments", on: false },
      { name: "adminHost", on: true },
    ],
    spend,
    updatedAt: at,
  },
  search: {
    users: [person(11)],
    payments: [
      { id: 42, amount: 19.99, status: "WAITING", email: "person42@example.test" },
    ],
    tickets: [{ id: 5, subject: "Question about invoice 5", status: "OPEN" }],
  },
};

export interface Sent {
  method: string;
  path: string;
  body: unknown;
}

export async function openPortal(
  page: Page,
  baseURL: string | undefined,
  {
    role = "owner" as StaffRole,
    step = "open" as "setup" | "code" | "open",
    override = undefined as Record<string, unknown> | undefined,
  } = {},
) {
  const sent: Sent[] = [];
  let current = step;
  await adminSession(page, baseURL);
  await authenticate(page);
  const session = () => ({
    userId: 7,
    name: "Visual User",
    email: "visual@example.test",
    role,
    permissions: permissionsOf(role),
    step: current,
    openUntil: Date.parse(at) + DAY / 2,
    freshUntil: Date.parse(at) + 600_000,
  });
  await mockApi(page, async (route, path) => {
    if (!path.startsWith("/staff-api/")) return false;
    const name = path.slice("/staff-api/".length);
    const request = route.request();
    if (request.method() !== "GET")
      sent.push({
        method: request.method(),
        path: name,
        body: request.postDataJSON(),
      });
    if (name === "session") await route.fulfill({ json: session() });
    else if (name === "second-step/setup")
      await route.fulfill({
        json: {
          key: "JBSWY3DPEHPK3PXP",
          link: "otpauth://totp/Genyxo:visual@example.test?secret=JBSWY3DPEHPK3PXP&issuer=Genyxo",
        },
      });
    else if (name.startsWith("second-step/")) {
      current = "open";
      await route.fulfill({
        json: {
          ...session(),
          session: session(),
          recoveryCodes: ["AAAA-BBBB-CCCC", "DDDD-EEEE-FFFF"],
        },
      });
    } else {
      const known = override?.[name] ?? answers[name];
      if (known !== undefined && request.method() === "GET")
        await route.fulfill({ json: known });
      else if (request.method() !== "GET") await route.fulfill({ json: {} });
      else await route.fulfill({ status: 404, json: { message: "Not found" } });
    }
    return true;
  });
  return sent;
}
