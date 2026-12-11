import {
  APIConnectionError,
  APIError,
  AuthenticationError,
  BadRequestError,
  GenyxoError,
  PermissionDeniedError,
  RateLimitError,
} from './errors.js';
import { parseSSEStream } from './sse.js';
import type {
  GenyxoClientOptions,
  MessageCreateParams,
  MessageResponse,
  MessageStreamChunk,
  MessageUsage,
  RequestOptions,
} from './types.js';

const DEFAULT_BASE_URL = 'https://api.genyxo.com';
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RETRIES = 2;
const RETRYABLE_STATUSES = new Set([408, 409, 429, 500, 502, 503, 504]);

function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 30_000);
  }
  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, Math.min(dateMs - Date.now(), 30_000));
  }
  return undefined;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function mapHttpError(status: number, bodyText: string, headers: Headers): GenyxoError {
  const requestId = headers.get('x-request-id') ?? undefined;
  let message = bodyText || `HTTP ${status}`;
  let code: string | undefined;

  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string; type?: string; code?: string };
      message?: string;
    };
    if (parsed.error?.message) message = parsed.error.message;
    else if (parsed.message) message = parsed.message;
    code = parsed.error?.code ?? parsed.error?.type;
  } catch {
    // keep raw text
  }

  const baseOpts: { requestId?: string; code?: string } = {};
  if (requestId !== undefined) baseOpts.requestId = requestId;
  if (code !== undefined) baseOpts.code = code;

  if (status === 400) return new BadRequestError(message, baseOpts);
  if (status === 401) return new AuthenticationError(message, baseOpts);
  if (status === 403) return new PermissionDeniedError(message, baseOpts);
  if (status === 429) {
    const retryAfterMs = parseRetryAfterMs(headers.get('retry-after'));
    return new RateLimitError(message, {
      ...baseOpts,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    });
  }
  return new APIError(message, { status, ...baseOpts });
}

function extractStreamChunk(eventId: string | undefined, eventType: string | undefined, raw: unknown): MessageStreamChunk {
  const chunk: MessageStreamChunk = { raw };
  if (eventId !== undefined) chunk.eventId = eventId;
  if (eventType !== undefined) chunk.eventType = eventType;

  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const deltaObj = obj['delta'];
    if (deltaObj && typeof deltaObj === 'object') {
      const d = deltaObj as Record<string, unknown>;
      if (typeof d['text'] === 'string') chunk.delta = d['text'];
      if (typeof d['stop_reason'] === 'string') chunk.finishReason = d['stop_reason'];
    }
    if (typeof obj['text'] === 'string' && chunk.delta === undefined) {
      chunk.delta = obj['text'];
    }
    if (obj['usage'] && typeof obj['usage'] === 'object') {
      chunk.usage = obj['usage'] as MessageUsage;
    }
  }
  return chunk;
}

export class MessagesResource {
  constructor(private readonly client: Genyxo) {}

  async create(
    params: MessageCreateParams,
    options?: RequestOptions,
  ): Promise<MessageResponse> {
    const res = await this.client.request('/v1/messages', {
      method: 'POST',
      body: JSON.stringify({ ...params, stream: false }),
      options,
    });

    const data = (await res.json()) as MessageResponse;
    const cacheStatus = res.headers.get('x-cache') ?? undefined;
    const dlpRaw = res.headers.get('x-dlp-redactions');
    const dlpRedactions = dlpRaw ? Number.parseInt(dlpRaw, 10) : undefined;
    const requestId = res.headers.get('x-request-id') ?? undefined;

    if (cacheStatus !== undefined || dlpRedactions !== undefined || requestId !== undefined) {
      data._meta = {
        ...(cacheStatus !== undefined ? { cacheStatus } : {}),
        ...(dlpRedactions !== undefined && Number.isFinite(dlpRedactions) ? { dlpRedactions } : {}),
        ...(requestId !== undefined ? { requestId } : {}),
      };
    }

    return data;
  }

  async *stream(
    params: MessageCreateParams,
    options?: RequestOptions,
  ): AsyncGenerator<MessageStreamChunk, void, unknown> {
    const res = await this.client.request('/v1/messages', {
      method: 'POST',
      body: JSON.stringify({ ...params, stream: true }),
      accept: 'text/event-stream',
      options,
    });

    if (!res.body) {
      throw new APIConnectionError('Empty response body for SSE stream');
    }

    for await (const evt of parseSSEStream(res.body, options?.signal)) {
      if (evt.data === '[DONE]') break;
      let parsed: unknown = evt.data;
      try {
        parsed = JSON.parse(evt.data);
      } catch {
        // non-JSON data payload
      }
      yield extractStreamChunk(evt.id, evt.event, parsed);
    }
  }

  async *resumeStream(
    streamId: string,
    options?: RequestOptions & { format?: 'anthropic' | 'openai' },
  ): AsyncGenerator<MessageStreamChunk, void, unknown> {
    const format = options?.format ?? 'anthropic';
    const path = `/v1/streams/${encodeURIComponent(streamId)}/events?format=${encodeURIComponent(format)}`;
    const res = await this.client.request(path, {
      method: 'GET',
      accept: 'text/event-stream',
      options,
    });

    if (!res.body) {
      throw new APIConnectionError('Empty response body for resumed SSE stream');
    }

    for await (const evt of parseSSEStream(res.body, options?.signal)) {
      if (evt.data === '[DONE]') break;
      let parsed: unknown = evt.data;
      try {
        parsed = JSON.parse(evt.data);
      } catch {
        // non-JSON data payload
      }
      yield extractStreamChunk(evt.id, evt.event, parsed);
    }
  }
}

export class Genyxo {
  public readonly messages: MessagesResource;

  private readonly apiKey: string;
  private readonly baseURL: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly defaultHeaders: Record<string, string>;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(options: GenyxoClientOptions = {}) {
    const resolvedKey = options.apiKey ?? process.env['GENYXO_API_KEY'] ?? '';
    if (!resolvedKey) {
      throw new AuthenticationError(
        'Missing Genyxo API key. Pass { apiKey } or set GENYXO_API_KEY.',
      );
    }

    this.apiKey = resolvedKey;
    this.baseURL = (options.baseURL ?? process.env['GENYXO_BASE_URL'] ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.defaultHeaders = options.defaultHeaders ?? {};
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.messages = new MessagesResource(this);
  }

  /** @internal */
  async request(
    path: string,
    init: {
      method: 'GET' | 'POST';
      body?: string;
      accept?: string;
      options?: RequestOptions | undefined;
    },
  ): Promise<Response> {
    const url = `${this.baseURL}${path.startsWith('/') ? path : `/${path}`}`;
    const timeoutMs = init.options?.timeoutMs ?? this.timeoutMs;

    const headers = new Headers({
      Authorization: `Bearer ${this.apiKey}`,
      Accept: init.accept ?? 'application/json',
      ...this.defaultHeaders,
      ...init.options?.headers,
    });

    if (init.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }
    if (init.options?.idempotencyKey) {
      headers.set('Idempotency-Key', init.options.idempotencyKey);
    }
    if (init.options?.lastEventId) {
      headers.set('Last-Event-ID', init.options.lastEventId);
    }

    let attempt = 0;
    while (true) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);
      const userSignal = init.options?.signal;
      const onUserAbort = () => controller.abort(userSignal?.reason);
      userSignal?.addEventListener('abort', onUserAbort, { once: true });

      try {
        const res = await this.fetchImpl(url, {
          method: init.method,
          headers,
          ...(init.body !== undefined ? { body: init.body } : {}),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        userSignal?.removeEventListener('abort', onUserAbort);

        if (res.ok) {
          return res;
        }

        const bodyText = await res.text();
        const err = mapHttpError(res.status, bodyText, res.headers);

        if (attempt < this.maxRetries && RETRYABLE_STATUSES.has(res.status)) {
          attempt++;
          const backoffMs =
            err instanceof RateLimitError && err.retryAfterMs !== undefined
              ? err.retryAfterMs
              : Math.min(250 * 2 ** (attempt - 1) + Math.floor(Math.random() * 100), 8000);
          await sleep(backoffMs, userSignal);
          continue;
        }

        throw err;
      } catch (err) {
        clearTimeout(timeoutId);
        userSignal?.removeEventListener('abort', onUserAbort);

        if (err instanceof GenyxoError) {
          throw err;
        }
        if (userSignal?.aborted) {
          throw new APIConnectionError('Request aborted by caller', err);
        }
        if (attempt < this.maxRetries) {
          attempt++;
          const backoffMs = Math.min(250 * 2 ** (attempt - 1), 4000);
          await sleep(backoffMs, userSignal);
          continue;
        }
        throw new APIConnectionError('Network error communicating with Genyxo API', err);
      }
    }
  }
}
