"use client";
import { useEffect, useRef, useState } from "react";

export type Account = {
  id: number;
  name?: string;
  email: string;
  avatar?: string;
  credits: number;
  role: string;
};
export type Preferences = {
  memory: boolean;
  timezone: string;
  customInstructions: string;
  responseLanguage: string;
  instructionSets?: InstructionSet[];
  tools?: Record<string, boolean>;
  sites?: SiteRules;
  defaultModel?: string | null;
};
export type InstructionSet = { id: string; name: string; text: string };
export type SiteRule = { host: string; allow: boolean };
export type SiteRules = { only: boolean; list: SiteRule[] };
export type Security = {
  hasPassword: boolean;
  emailVerified: boolean;
  providers: string[];
};
export type Usage = {
  totalCredits: number;
  requests: number;
  period: number;
  timezone: string;
  days: { date: string; credits: number; requests: number }[];
  models: { name: string; credits: number; requests: number }[];
};
type LedgerItem = {
  id: number;
  description?: string;
  type: "PURCHASE" | "SPEND" | "REFUND";
  status: string;
  amount: number;
  creditsAmount: number;
  createdAt: string;
};
export type Ledger = {
  items: LedgerItem[];
  meta: { totalItems: number; totalPages: number; currentPage: number };
};
export type Affiliate = {
  balance: number;
  invitedCount: number;
  referralLink: string;
};

export class AccountError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** Per-field problems from RFC 7807 "invalidParams". */
    public readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

export async function accountRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = localStorage.getItem("authToken");
  if (!token) throw new AccountError("Sign in to manage your account.", 401);
  const response = await fetch(`/api/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new AccountError(
      Array.isArray(data.message)
        ? data.message.join(" ")
        : data.detail || data.message || `Request failed (${response.status})`,
      response.status,
      Object.fromEntries(
        (Array.isArray(data.invalidParams) ? data.invalidParams : [])
          .filter(
            (item: { field?: unknown; reason?: unknown }) =>
              typeof item?.field === "string" &&
              typeof item?.reason === "string",
          )
          .map((item: { field: string; reason: string }) => [
            item.field,
            item.reason,
          ]),
      ),
    );
  return data as T;
}

/**
 * Downloads a file the API serves to this account (an invoice PDF) and
 * returns the name it was saved under.
 */
export async function accountDownload(path: string): Promise<string> {
  const token = localStorage.getItem("authToken");
  if (!token) throw new AccountError("Sign in to manage your account.", 401);
  const response = await fetch(`/api/${path}`, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new AccountError(
      data.detail || data.message || `Request failed (${response.status})`,
      response.status,
    );
  }
  const name =
    /filename="([^"]+)"/.exec(
      response.headers.get("content-disposition") || "",
    )?.[1] || "invoice.pdf";
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const hasLists =
  (...keys: readonly string[]) =>
  (value: unknown) =>
    isObject(value) && keys.every((key) => Array.isArray(value[key]));

export function useAccountResource<T>(
  path: string,
  isValid?: (value: unknown) => boolean,
) {
  const check = useRef(isValid);
  const [state, setState] = useState<{
    path: string;
    data: T | null;
    error: AccountError | null;
    loading: boolean;
  }>({ path, data: null, error: null, loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    accountRequest<T>(path, { signal: request.signal }).then(
      (data) => {
        if (request.signal.aborted) return;
        const complete = !check.current || check.current(data);
        setState({
          path,
          data: complete ? data : null,
          error: complete ? null : new AccountError("Incomplete response", 502),
          loading: false,
        });
      },
      (error) => {
        if (!request.signal.aborted)
          setState({ path, data: null, error, loading: false });
      },
    );
    return () => request.abort();
  }, [path, revision]);
  return {
    data: state.path === path ? state.data : null,
    error: state.path === path ? state.error : null,
    loading: state.path !== path || state.loading,
    refresh: () => {
      setState((old) => ({ ...old, loading: true, error: null }));
      setRevision((old) => old + 1);
    },
    reload: () => setRevision((old) => old + 1),
    change: (next: (data: T) => T) =>
      setState((old) =>
        old.data === null ? old : { ...old, data: next(old.data) },
      ),
  };
}

export function cacheAccount(account: Account) {
  try {
    for (const [key, value] of Object.entries({
      userName: account.name || "",
      userEmail: account.email,
      userAvatar: account.avatar || "",
      userCredits: String(account.credits),
    }))
      localStorage.setItem(key, value);
    document.dispatchEvent(new Event("genyxo:session"));
  } catch {
    /* The server remains the source of truth when browser storage is full. */
  }
}

export { signOutSession as signOut } from "@/entities/session";
