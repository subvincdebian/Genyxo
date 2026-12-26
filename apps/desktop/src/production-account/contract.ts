/** Versioned Account-to-desktop display values; no session identifiers or credentials. */
export type AccountState =
  "unavailable" | "signed-out" | "awaiting-browser" | "signed-in";
export type OfficialDestination = "account" | "chat";
export type AccountStatus = Readonly<{
  state: AccountState;
  canOpenWeb: boolean;
  canSignIn: boolean;
  canReadCatalog: boolean;
  canChat: boolean;
  verificationCode?: string;
}>;
export type CatalogModel = Readonly<{
  id: string;
  label: string;
  creditCost: number;
  reasoningLevels: readonly [];
}>;
export type Catalog = Readonly<{
  version: 1;
  models: readonly CatalogModel[];
  capabilities: Readonly<{ stream: false; stop: false }>;
}>;
const states: AccountState[] = [
  "unavailable",
  "signed-out",
  "awaiting-browser",
  "signed-in",
];
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
function hasOnly(r: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(r).every((k) => allowed.includes(k));
}
export function officialDestination(raw: unknown): raw is OfficialDestination {
  return raw === "account" || raw === "chat";
}
export function readAccountStatus(raw: unknown): AccountStatus | null {
  const r = record(raw);
  if (
    !r ||
    !hasOnly(r, [
      "state",
      "canOpenWeb",
      "canSignIn",
      "canReadCatalog",
      "canChat",
      "verificationCode",
    ]) ||
    !states.includes(r.state as AccountState) ||
    typeof r.canOpenWeb !== "boolean" ||
    typeof r.canSignIn !== "boolean" ||
    typeof r.canReadCatalog !== "boolean" ||
    typeof r.canChat !== "boolean"
  )
    return null;
  const state = r.state as AccountState;
  if (
    (state !== "signed-in" && (r.canReadCatalog || r.canChat)) ||
    (r.canChat && !r.canReadCatalog) ||
    ((state === "signed-in" || state === "awaiting-browser") && r.canSignIn)
  )
    return null;
  const result = {
    state,
    canOpenWeb: r.canOpenWeb,
    canSignIn: r.canSignIn,
    canReadCatalog: r.canReadCatalog,
    canChat: r.canChat,
  };
  if (r.verificationCode !== undefined) {
    if (
      state !== "awaiting-browser" ||
      typeof r.verificationCode !== "string" ||
      !/^\d{8}$/.test(r.verificationCode)
    )
      return null;
    return { ...result, verificationCode: r.verificationCode };
  }
  return result;
}
const safeModel = (id: unknown): id is string =>
  typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(id);
const safeLabel = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 120 &&
  value.trim().length > 0 &&
  ![...value].some((ch) => {
    const n = ch.codePointAt(0)!;
    return (
      n < 32 ||
      n === 127 ||
      (n >= 0x202a && n <= 0x202e) ||
      (n >= 0x2066 && n <= 0x2069)
    );
  });
/** V1 only describes read-only text-model availability. No stream, stop, routing override or billed request. */
export function readCatalog(raw: unknown): Catalog | null {
  const r = record(raw),
    features = record(r?.capabilities);
  if (
    !r ||
    r.version !== 1 ||
    !hasOnly(r, ["version", "models", "capabilities"]) ||
    !features ||
    !hasOnly(features, ["stream", "stop"]) ||
    features.stream !== false ||
    features.stop !== false ||
    !Array.isArray(r.models) ||
    r.models.length > 128
  )
    return null;
  const models: CatalogModel[] = [];
  const used = new Set<string>();
  for (const item of r.models) {
    const m = record(item);
    if (
      !m ||
      !hasOnly(m, ["id", "label", "creditCost", "reasoningLevels"]) ||
      !safeModel(m.id) ||
      used.has(m.id) ||
      !safeLabel(m.label) ||
      typeof m.creditCost !== "number" ||
      !Number.isSafeInteger(m.creditCost) ||
      m.creditCost < 0 ||
      !Array.isArray(m.reasoningLevels) ||
      m.reasoningLevels.length !== 0
    )
      return null;
    used.add(m.id);
    models.push({
      id: m.id,
      label: m.label,
      creditCost: m.creditCost,
      reasoningLevels: [],
    });
  }
  return { version: 1, models, capabilities: { stream: false, stop: false } };
}
export function catalogAllowed(status: AccountStatus | null | undefined) {
  return status?.state === "signed-in" && status.canReadCatalog;
}
export function canBegin(status: AccountStatus | null | undefined) {
  return (
    !!status?.canSignIn &&
    (status.state === "signed-out" || status.state === "unavailable")
  );
}
export type AccountAction = "begin" | "cancel" | "logout" | "status";
