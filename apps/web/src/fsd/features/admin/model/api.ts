export class StaffError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type Query = Record<string, string | number | boolean | null | undefined>;

export function withQuery(path: string, query: Query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== null && value !== "")
      params.set(key, String(value));
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

async function reason(response: Response) {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "message" in body) {
      const { message } = body;
      if (typeof message === "string") return message;
      if (Array.isArray(message)) return message.join(" ");
    }
  } catch {
    return "";
  }
  return "";
}

interface Send {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  once?: string;
}

async function send(path: string, { method, body, signal, once }: Send) {
  const response = await fetch(`/api/staff-api/${path}`, {
    method,
    signal,
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(once ? { "Idempotency-Key": once } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok)
    throw new StaffError(response.status, await reason(response));
  return response;
}

export async function staffApi<Result>(path: string, options: Send = {}) {
  const response = await send(path, options);
  return (await response.json()) as Result;
}

export async function staffDownload(path: string, name: string) {
  const response = await send(path, {});
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
