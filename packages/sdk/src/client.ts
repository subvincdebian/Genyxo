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
  ModelInfo,
  RequestOptions,
} from './types.js';

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_IDLE_TIMEOUT_MS = 60_000;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function streamError(eventType: string | undefined, raw: unknown): APIError | undefined {
  if (!isRecord(raw)) {
    return eventType === 'error' ? new APIError('The stream failed', { status: 502 }) : undefined;
  }
  const details = isRecord(raw['error']) ? raw['error'] : undefined;
  if (eventType !== 'error' && raw['type'] !== 'error' && !details) return undefined;
  const message = details?.['message'] ?? raw['error_message'];
  const code = details?.['type'] ?? raw['error_code'];
  return new APIError(typeof message === 'string' && message ? message : 'The stream failed', {
    status: 502,
    ...(typeof code === 'string' ? { code } : {}),
  });
}

function extractStreamChunk(eventId: string | undefined, eventType: string | undefined, raw: unknown): MessageStreamChunk {
  const chunk: MessageStreamChunk = { raw };
  if (eventId !== undefined) chunk.eventId = eventId;
  if (eventType !== undefined) chunk.eventType = eventType;
  if (!isRecord(raw)) return chunk;

  const choice: unknown = Array.isArray(raw['choices']) ? raw['choices'][0] : undefined;
  const source = isRecord(choice) ? choice : raw;
  const delta = source['delta'];
  if (isRecord(delta)) {
    const text = delta['text'] ?? delta['content'];
    if (typeof text === 'string') chunk.delta = text;
  }
  if (typeof raw['text'] === 'string' && chunk.delta === undefined) chunk.delta = raw['text'];

  const reason = (isRecord(delta) ? delta['stop_reason'] : undefined) ?? raw['stop_reason'] ?? source['finish_reason'];
  if (typeof reason === 'string' && reason) chunk.finishReason = reason;
  if (isRecord(raw['usage'])) chunk.usage = raw['usage'] as unknown as MessageUsage;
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

    yield* this.read(res, options);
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

    yield* this.read(res, options);
  }

  private async *read(res: Response, options?: RequestOptions): AsyncGenerator<MessageStreamChunk, void, unknown> {
    if (!res.body) {
      throw new APIConnectionError('Empty response body for SSE stream');
    }

    const idleTimeoutMs = options?.idleTimeoutMs ?? this.client.idleTimeoutMs;
    for await (const evt of parseSSEStream(res.body, options?.signal, idleTimeoutMs)) {
      if (evt.data === '[DONE]') return;
      let parsed: unknown = evt.data;
      try {
        parsed = JSON.parse(evt.data);
      } catch {
        parsed = evt.data;
      }
      const failure = streamError(evt.event, parsed);
      if (failure) throw failure;
      yield extractStreamChunk(evt.id, evt.event, parsed);
      if (evt.event === 'message_stop' || (isRecord(parsed) && parsed['type'] === 'message_stop')) return;
    }
    if (!options?.signal?.aborted) {
      throw new APIConnectionError('The stream ended before the answer was finished');
    }
  }
}

export class ModelsResource {
  constructor(private readonly client: Genyxo) {}

  async list(options?: RequestOptions): Promise<ModelInfo[]> {
    const res = await this.client.request('/v1/models', { method: 'GET', options });
    const body = (await res.json()) as { data?: ModelInfo[] };
    return body.data ?? [];
  }
}

export class Genyxo {
  public readonly messages: MessagesResource;
  public readonly models: ModelsResource;
  public readonly idleTimeoutMs: number;

  private readonly apiKey: string;
  public readonly baseURL: string;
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
    const baseURL = (options.baseURL ?? process.env['GENYXO_BASE_URL'] ?? '').trim();
    if (!baseURL) {
      throw new GenyxoError('Missing Genyxo API address. Pass { baseURL } or set GENYXO_BASE_URL.');
    }
    if (!URL.canParse(baseURL) || !/^https?:$/.test(new URL(baseURL).protocol)) {
      throw new GenyxoError('The Genyxo API address must be a full http(s) URL.');
    }
    this.baseURL = baseURL.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.defaultHeaders = options.defaultHeaders ?? {};
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.messages = new MessagesResource(this);
    this.models = new ModelsResource(this);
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
    } else if (init.method === 'POST' && !headers.has('Idempotency-Key')) {
      headers.set('Idempotency-Key', globalThis.crypto.randomUUID());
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
