import {
  AuthLoginRequest,
  AuthLoginRequestSchema,
  AuthLoginResponse,
  AuthLoginResponseSchema,
  HealthStatus,
  HealthStatusSchema,
} from "./schemas";

export interface ApiClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  headers?: Record<string, string>;
}

export class ContractClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
    message?: string,
  ) {
    super(message ?? `Request failed with status ${status}`);
    this.name = "ContractClientError";
  }
}

export function createApiClient(options: ApiClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  async function request<T>(
    path: string,
    init: RequestInit,
    parse: (data: unknown) => T,
  ): Promise<T> {
    const response = await fetchFn(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...options.headers,
        ...init.headers,
      },
    });
    const text = await response.text();
    const payload = text ? (JSON.parse(text) as unknown) : undefined;
    if (!response.ok) {
      throw new ContractClientError(response.status, payload);
    }
    return parse(payload);
  }

  return {
    getHealthReadiness(): Promise<HealthStatus> {
      return request("/health/readiness", { method: "GET" }, (data) =>
        HealthStatusSchema.parse(data),
      );
    },
    login(body: AuthLoginRequest): Promise<AuthLoginResponse> {
      const validated = AuthLoginRequestSchema.parse(body);
      return request(
        "/auth/login",
        { method: "POST", body: JSON.stringify(validated) },
        (data) => AuthLoginResponseSchema.parse(data),
      );
    },
  };
}
