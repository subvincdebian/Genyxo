export class GenyxoError extends Error {
  public readonly status?: number;
  public readonly code?: string;
  public readonly requestId?: string;

  constructor(
    message: string,
    opts?: { status?: number; code?: string; requestId?: string; cause?: unknown },
  ) {
    super(message, opts?.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = 'GenyxoError';
    if (opts?.status !== undefined) this.status = opts.status;
    if (opts?.code !== undefined) this.code = opts.code;
    if (opts?.requestId !== undefined) this.requestId = opts.requestId;
  }
}

export class AuthenticationError extends GenyxoError {
  constructor(message: string, opts?: { requestId?: string; code?: string }) {
    super(message, { status: 401, ...opts });
    this.name = 'AuthenticationError';
  }
}

export class PermissionDeniedError extends GenyxoError {
  constructor(message: string, opts?: { requestId?: string; code?: string }) {
    super(message, { status: 403, ...opts });
    this.name = 'PermissionDeniedError';
  }
}

export class BadRequestError extends GenyxoError {
  constructor(message: string, opts?: { requestId?: string; code?: string }) {
    super(message, { status: 400, ...opts });
    this.name = 'BadRequestError';
  }
}

export class RateLimitError extends GenyxoError {
  public readonly retryAfterMs?: number;

  constructor(
    message: string,
    opts?: { requestId?: string; code?: string; retryAfterMs?: number },
  ) {
    super(message, { status: 429, ...opts });
    this.name = 'RateLimitError';
    if (opts?.retryAfterMs !== undefined) this.retryAfterMs = opts.retryAfterMs;
  }
}

export class APIError extends GenyxoError {
  constructor(
    message: string,
    opts: { status: number; requestId?: string; code?: string },
  ) {
    super(message, opts);
    this.name = 'APIError';
  }
}

export class APIConnectionError extends GenyxoError {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'APIConnectionError';
  }
}
