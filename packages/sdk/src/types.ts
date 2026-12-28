export type MessageRole = 'user' | 'assistant' | 'system';

export interface MessageInput {
  role: MessageRole;
  content: string;
  cache_control?: boolean;
}

export interface MessageCreateParams {
  model: string;
  messages: MessageInput[];
  system?: string;
  max_tokens?: number;
  temperature?: number;
  enable_prompt_cache?: boolean;
  fallback_models?: string[];
  stream_id?: string;
}

export interface MessageUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

export interface TextContentBlock {
  type: 'text';
  text: string;
}

export interface MessageResponse {
  id: string;
  type: 'message';
  role: 'assistant';
  model: string;
  stop_reason: string | null;
  content: TextContentBlock[];
  usage: MessageUsage;
  /** Response metadata extracted from gateway headers (X-Cache, X-DLP-Redactions). */
  _meta?: {
    cacheStatus?: string;
    dlpRedactions?: number;
    requestId?: string;
  };
}

export interface ModelInfo {
  id: string;
  object: string;
  owned_by?: string;
}

export interface StreamEvent {
  id?: string;
  event?: string;
  data: string;
}

export interface MessageStreamChunk {
  eventId?: string;
  eventType?: string;
  delta?: string;
  finishReason?: string;
  usage?: MessageUsage;
  raw: unknown;
}

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  idleTimeoutMs?: number;
  idempotencyKey?: string;
  headers?: Record<string, string>;
  lastEventId?: string;
}

export interface GenyxoClientOptions {
  apiKey?: string;
  baseURL?: string;
  timeoutMs?: number;
  idleTimeoutMs?: number;
  maxRetries?: number;
  defaultHeaders?: Record<string, string>;
  fetch?: typeof globalThis.fetch;
}
