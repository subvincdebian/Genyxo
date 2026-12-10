import type { paths } from "../../../../types/api-schema";

export type ApiPath = keyof paths;
export type ApiMethod<P extends ApiPath> = keyof paths[P];

export type ApiResponseJson<
  P extends ApiPath,
  M extends ApiMethod<P>,
> = paths[P][M] extends { responses: { 200: { content: { "application/json": infer R } } } }
  ? R
  : paths[P][M] extends { responses: { 201: { content: { "application/json": infer R } } } }
    ? R
    : unknown;

/**
 * Typed fetch helper bound to the generated OpenAPI `paths` contract
 * (`apps/web/types/api-schema.d.ts`).
 */
export async function apiSchemaFetch<P extends ApiPath, M extends ApiMethod<P>>(
  path: P,
  method: M,
  init?: Omit<RequestInit, "method">,
): Promise<ApiResponseJson<P, M>> {
  const response = await fetch(String(path), {
    ...init,
    method: String(method).toUpperCase(),
    credentials: init?.credentials ?? "include",
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!response.ok) {
    throw new Error(`API ${String(method).toUpperCase()} ${String(path)} failed (${response.status})`);
  }

  return (await response.json()) as ApiResponseJson<P, M>;
}
