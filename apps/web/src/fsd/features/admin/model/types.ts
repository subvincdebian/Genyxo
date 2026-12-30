export type StaffRole =
  | "owner"
  | "admin"
  | "finance"
  | "support"
  | "analyst"
  | "investor";

export const STAFF_ROLES: readonly StaffRole[] = [
  "owner",
  "admin",
  "finance",
  "support",
  "analyst",
  "investor",
];

export interface StaffSession {
  userId: number;
  name: string;
  email: string;
  role: StaffRole;
  permissions: string[];
  step: "setup" | "code" | "open";
  openUntil: number | null;
  freshUntil: number | null;
}

export interface Compared {
  value: number | null;
  previous: number | null;
}

export interface Report {
  period: {
    from: string;
    to: string;
    days: number;
    previousFrom: string;
    previousTo: string;
  };
  updatedAt: string;
  since: { activity: string | null; aiCost: string | null };
}

export type Totals = Record<string, Compared>;

export interface OverviewReport extends Report {
  totals: Totals;
  days: string[];
  series: Record<
    "dau" | "wau" | "mau" | "newUsers" | "net" | "aiCost",
    number[]
  >;
}

export interface Cohort {
  week: string;
  size: number | null;
  weeks: (number | null)[];
}

export interface GrowthReport extends Report {
  totals: Totals;
  days: string[];
  series: Record<
    "newUsers" | "activated" | "referred" | "web" | "desktop" | "api",
    number[]
  >;
  cohorts: Cohort[];
  funnel: { event: string; label: string | null; count: number }[];
  referrals: { invited: number; bought: number };
}

export interface RevenueReport extends Report {
  totals: Totals;
  days: string[];
  series: Record<
    | "revenue"
    | "refunds"
    | "net"
    | "orders"
    | "aiCost"
    | "creditsSold"
    | "creditsSpent"
    | "creditsGiven",
    number[]
  >;
  packs: { name: string; revenue: number; orders: number }[];
  providers: { name: string; revenue: number }[];
}

export interface PricesReport extends Report {
  creditPrice: number;
  packs: {
    id: number;
    name: string;
    price: number;
    credits: number;
    creditPrice: number;
    orders: number;
    revenue: number;
  }[];
  models: {
    id: string;
    type: string;
    credits: number;
    answers: number;
    cost: number | null;
    margin: number | null;
  }[];
}

export type PriceFinding = {
  kind: "gone" | "leaving" | "dearer" | "cheaper" | "newer" | "fresh";
  model: string;
  replaces?: string;
  until?: string;
  ours?: { input: number; output: number };
  now?: { input: number; output: number };
  credits?: number;
  advised?: number;
  score?: number;
};

export interface PriceWatch {
  report: { at: string; checked: number; findings: PriceFinding[] } | null;
}

export interface Spend {
  serviceUsd: number;
  accountUsd: number;
  todayUsd: number;
}

export interface AiReport extends Report {
  totals: Totals;
  days: string[];
  series: Record<"messages" | "chats" | "aiCost", number[]>;
  share: { name: string; value: number }[];
  models: {
    model: string;
    kind: string;
    answers: number;
    errors: number;
    inputTokens: number;
    cachedTokens?: number;
    outputTokens: number;
    firstTokenMs: number | null;
    cost: number;
  }[];
  failures?: { model: string; reason: string; total: number }[];
  media: { kind: string; total: number; failed: number }[];
  spend: Spend;
}

export interface BoardWeek {
  week: string;
  value: number | null;
}

export interface BoardReport extends Report {
  totals: Totals;
  days: string[];
  series: {
    mau: (number | null)[];
    newUsers: BoardWeek[];
    net: BoardWeek[] | null;
  };
  cohorts: Cohort[];
}

export interface Attention {
  stuckPayments: number;
  oldTickets: number;
  failedJobs: number;
  failedSteps: number;
  priceChanges?: number;
  spendShare: number | null;
}

export interface PageOf<Row> {
  data: Row[];
  meta: { total: number; page: number; lastPage: number };
}

export interface UserRow {
  id: number;
  email: string;
  name: string | null;
  verified: boolean;
  credits: number;
  createdAt: string | null;
  blocked: boolean;
}

export type TicketStatus = "OPEN" | "IN_PROGRESS" | "CLOSED";
export type TicketPriority = "LOW" | "MEDIUM" | "HIGH";

export interface UserCard {
  id: number;
  email: string;
  name: string | null;
  verified: boolean;
  credits: number;
  createdAt: string | null;
  blockedAt: string | null;
  lastActiveDay: string | null;
  staff: boolean;
  sessions: number;
  chats: number;
  tickets: {
    id: number;
    subject: string;
    status: TicketStatus;
    createdAt: string;
  }[];
  gifts: {
    id: number;
    creditsAmount: number;
    description: string | null;
    createdAt: string;
  }[];
  payments: {
    orders: number;
    amount: number;
    recent: {
      id: number;
      amount: number;
      creditsAmount: number;
      status: string;
      provider: string;
      createdAt: string;
    }[];
  } | null;
  giftLimit: { each: number; day: number } | null;
}

export interface PaymentRow {
  id: number;
  amount: number;
  creditsAmount: number;
  status: string;
  type: string;
  provider: string;
  createdAt: string;
  userId: number;
  description: string | null;
  user?: { id: number; email: string; name: string | null } | null;
}

export interface PaymentEvent {
  id: number;
  source: string;
  outcome: string;
  paymentStatus?: string | null;
  creditsAdded: number;
  note: string | null;
  createdAt: string;
}

export interface InvoiceCheck {
  ok: boolean;
  series: {
    series: string;
    issued: number;
    lastNumber: number;
    missing: number[];
  }[];
}

export interface TicketFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface TicketRow {
  id: number;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  assigneeId: number | null;
  assigneeName: string | null;
  createdAt: string;
  updatedAt: string | null;
  userId: number;
  user: { id: number; email: string; name: string | null } | null;
}

export interface TicketThread extends Omit<TicketRow, "assigneeName"> {
  messages: {
    id: number;
    author: "user" | "staff";
    authorName: string | null;
    body: string;
    createdAt: string;
    files: TicketFile[];
  }[];
  assignees: { id: number; name: string }[];
}

export interface AuditRow {
  id: string;
  actorId: number | null;
  userId: number | null;
  action: string;
  resource: string;
  resourceId: string | null;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  ipAddress: string | null;
  status: string;
  createdAt: string;
}

export interface AuditPage {
  items: AuditRow[];
  total: number;
  page: number;
  totalPages: number;
  people: Record<string, string>;
}

export interface TeamMember {
  id: number;
  userId: number;
  role: StaffRole;
  status: "active" | "suspended";
  name: string | null;
  email: string;
  secondStep: boolean;
  createdAt: string;
  lastSeenAt: string | null;
}

export interface SystemState {
  database: boolean;
  cache: boolean;
  queue: {
    ok: boolean;
    waiting: number;
    active: number;
    delayed: number;
    failed: number;
    workers: number;
  } | null;
  maintenance: {
    at: string;
    steps: { name: string; ok: boolean; count: number | null }[];
  } | null;
  alerts: Record<"telegram" | "email" | "sentry", boolean>;
  features: { name: string; on: boolean }[];
  spend: Spend;
  updatedAt: string;
}

export interface SearchResult {
  users: { id: number; email: string; name: string | null }[];
  payments: {
    id: number;
    amount: number;
    status: string;
    email: string | null;
  }[];
  tickets: { id: number; subject: string; status: TicketStatus }[];
}
