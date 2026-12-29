export const STAFF_ROLES = [
  "owner",
  "admin",
  "finance",
  "support",
  "analyst",
  "investor",
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_PERMISSIONS = [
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
export type StaffPermissionName = (typeof STAFF_PERMISSIONS)[number];

const OWNER_ONLY: readonly StaffPermissionName[] = ["spend.manage"];

const GRANTS: Readonly<Record<StaffRole, readonly StaffPermissionName[]>> = {
  owner: STAFF_PERMISSIONS,
  admin: STAFF_PERMISSIONS.filter((name) => !OWNER_ONLY.includes(name)),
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

export const permissionsOf = (role: StaffRole) => GRANTS[role];

export const allows = (role: StaffRole, permission: StaffPermissionName) =>
  GRANTS[role].includes(permission);

export const isStaffRole = (value: unknown): value is StaffRole =>
  (STAFF_ROLES as readonly unknown[]).includes(value);

const MANAGED_BY_OWNER: readonly StaffRole[] = ["owner", "admin"];

export const mayManage = (actor: StaffRole, target: StaffRole) =>
  actor === "owner" ||
  (actor === "admin" && !MANAGED_BY_OWNER.includes(target));

export const keepsAdminRole = (role: StaffRole) =>
  MANAGED_BY_OWNER.includes(role);
