export const periods = [7, 30, 90] as const;
export type Period = (typeof periods)[number];
export type AccountProfile = Readonly<{
  version: 1;
  name: string | null;
  email: string | null;
}>;
export type Usage = Readonly<{
  version: 1;
  period: Period;
  timezone: "UTC";
  totalCredits: number;
  requests: number;
  creditsBalance: number;
  days: readonly { date: string; credits: number; requests: number }[];
  models: readonly { name: string; credits: number; requests: number }[];
}>;
export type ProtectedRead<T> =
  { state: "ready"; data: T } | { state: "consentRequired" };
const exact = (raw: unknown, keys: string[]) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  return Object.keys(data).length === keys.length &&
    keys.every((k) => Object.hasOwn(data, k))
    ? data
    : null;
};
const isField = (s: unknown, max: number): s is string =>
  typeof s === "string" &&
  s.length > 0 &&
  s === s.trim() &&
  s.length <= max * 2 &&
  [...s].length <= max &&
  !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(s);
const isCredit = (x: unknown): x is number =>
  typeof x === "number" &&
  Number.isFinite(x) &&
  0 <= x &&
  x <= Number.MAX_SAFE_INTEGER;
const isCount = (x: unknown): x is number =>
  isCredit(x) && Number.isSafeInteger(x);
const utcDate = (d: unknown): number | null => {
  if (
    typeof d !== "string" ||
    !/^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/u.test(d) ||
    d.startsWith("0000")
  )
    return null;
  const time = Date.parse(d + "T00:00:00Z");
  return Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === d
    ? time
    : null;
};
function readProtected<T>(
  raw: unknown,
  read: (v: unknown) => T | null,
): ProtectedRead<T> | null {
  if (exact(raw, ["state"])?.state === "consentRequired")
    return { state: "consentRequired" };
  const result = exact(raw, ["state", "data"]);
  if (result?.state !== "ready") return null;
  const data = read(result.data);
  return data ? { state: "ready", data } : null;
}
export type NameAccess =
  | { state: "editable"; data: { version: 1; expectedName: string | null } }
  | { state: "consentRequired" | "notEditable" };
export type NameWriteResult =
  | {
      state: "confirmed";
      data: { status: "saved" | "unchanged"; name: string };
    }
  | { state: "invalid" | "conflict" | "consentRequired" | "uncertain" };
const disallowedName = /[<>\p{Cc}\p{Cs}\p{Bidi_Control}]/u;
const isBaseline = (name: unknown): name is string | null =>
  name === null ||
  (typeof name === "string" &&
    name.length <= 510 &&
    [...name].length <= 255 &&
    !disallowedName.test(name));
export function normalizeDisplayName(raw: string): string | null {
  if (raw.length > 120 || disallowedName.test(raw)) return null;
  const name = raw.trim().normalize("NFC");
  const length = [...name].length;
  return length >= 2 && length <= 50 ? name : null;
}
export function readNameAccess(raw: unknown): NameAccess | null {
  const state = exact(raw, ["state"])?.state;
  if (state === "consentRequired" || state === "notEditable") return { state };
  const result = exact(raw, ["state", "data"]);
  if (result?.state !== "editable") return null;
  const data = exact(result.data, ["version", "expectedName"]);
  return data?.version === 1 && isBaseline(data.expectedName)
    ? {
        state: "editable",
        data: { version: 1, expectedName: data.expectedName },
      }
    : null;
}
export function validNameWrite(
  name: string,
  expectedName: unknown,
): expectedName is string | null {
  return normalizeDisplayName(name) === name && isBaseline(expectedName);
}
export function readNameWrite(
  raw: unknown,
  submitted: string,
): NameWriteResult | null {
  const state = exact(raw, ["state"])?.state;
  if (
    state === "invalid" ||
    state === "conflict" ||
    state === "consentRequired" ||
    state === "uncertain"
  )
    return { state };
  const result = exact(raw, ["state", "data"]);
  if (result?.state !== "confirmed") return null;
  const data = exact(result.data, ["status", "name"]);
  if (
    !data ||
    (data.status !== "unchanged" && data.status !== "saved") ||
    data.name !== submitted ||
    normalizeDisplayName(submitted) !== submitted
  )
    return null;
  return { state: "confirmed", data: { status: data.status, name: submitted } };
}

export function readProfile(
  raw: unknown,
): ProtectedRead<AccountProfile> | null {
  return readProtected(raw, (v) => {
    const x = exact(v, ["version", "name", "email"]);
    if (
      !x ||
      x.version !== 1 ||
      !(x.name === null || isField(x.name, 120)) ||
      !(
        x.email === null ||
        (isField(x.email, 254) && /^[\x21-\x7e]+@[\x21-\x7e]+$/u.test(x.email))
      )
    )
      return null;
    return { version: 1, name: x.name, email: x.email };
  });
}
export function readUsage(
  raw: unknown,
  period: Period,
): ProtectedRead<Usage> | null {
  return readProtected(raw, (v) => {
    const x = exact(v, [
      "version",
      "period",
      "timezone",
      "days",
      "totalCredits",
      "requests",
      "models",
      "creditsBalance",
    ]);
    if (
      !x ||
      !periods.includes(period) ||
      x.version !== 1 ||
      x.period !== period ||
      x.timezone !== "UTC" ||
      !isCredit(x.creditsBalance) ||
      !isCredit(x.totalCredits) ||
      !isCount(x.requests) ||
      !Array.isArray(x.days) ||
      x.days.length !== period ||
      !Array.isArray(x.models) ||
      x.models.length > 64
    )
      return null;
    const days: Usage["days"][number][] = [],
      models: Usage["models"][number][] = [];
    let last: number | null = null;
    for (const day of x.days) {
      const r = exact(day, ["date", "credits", "requests"]);
      if (
        !r ||
        typeof r.date !== "string" ||
        !isCredit(r.credits) ||
        !isCount(r.requests)
      )
        return null;
      const d = utcDate(r.date);
      if (d === null || (last !== null && d - last !== 86_400_000)) return null;
      last = d;
      days.push({ date: r.date, credits: r.credits, requests: r.requests });
    }
    const names = new Set<string>();
    for (const row of x.models) {
      const r = exact(row, ["name", "credits", "requests"]);
      if (
        !r ||
        !isField(r.name, 120) ||
        names.has(r.name) ||
        !isCredit(r.credits) ||
        !isCount(r.requests)
      )
        return null;
      names.add(r.name);
      models.push({ name: r.name, credits: r.credits, requests: r.requests });
    }
    const total = days.reduce((sum, d) => sum + d.credits, 0);
    if (
      days.reduce((sum, d) => sum + d.requests, 0) !== x.requests ||
      Math.abs(total - x.totalCredits) > Math.max(1e-9, Math.abs(total) * 1e-12)
    )
      return null;
    return {
      version: 1,
      period,
      timezone: "UTC",
      days,
      models,
      totalCredits: x.totalCredits,
      requests: x.requests,
      creditsBalance: x.creditsBalance,
    };
  });
}
export function dailyCsv(data: Usage): string {
  return (
    [
      "date_utc,credits,requests",
      ...data.days.map(({ date, credits, requests }) =>
        [date, credits, requests].join(","),
      ),
    ].join("\r\n") + "\r\n"
  );
}
