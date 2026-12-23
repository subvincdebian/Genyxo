import { Injectable } from "@nestjs/common";
import { readGatewayEvents } from "./connect-events";
import { ConfigService } from "@nestjs/config";

export interface GatewayChatMessage {
  role: string;
  content: string;
  cache_control?: boolean;
}

export interface GatewayTokenUsage {
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  cache_creation_tokens: number;
  total_tokens: number;
}

export interface GatewayCompleteRequest {
  org_id?: string;
  user_id?: string;
  model: string;
  system_prompt?: string;
  messages: GatewayChatMessage[];
  max_tokens?: number;
  temperature?: number;
  json_mode?: boolean;
  enable_prompt_cache?: boolean;
  fallback_models?: string[];
}

export interface GatewayCompleteResponse {
  content: string;
  provider: string;
  model: string;
  finish_reason: string;
  usage: GatewayTokenUsage;
  latency_ms: number;
}

export interface GatewayStreamRequest extends GatewayCompleteRequest {
  stream_id?: string;
  last_event_id?: string;
  /** For non-resumable Account calls only. The new producer belongs to this RPC. */
  cancel_on_disconnect?: boolean;
}

export interface GatewayStreamEvent {
  event_id: string;
  stream_id: string;
  seq: number;
  type: "started" | "delta" | "usage" | "done" | "error";
  delta?: string;
  finish_reason?: string;
  usage?: GatewayTokenUsage;
  provider?: string;
  model?: string;
  error_code?: string;
  error_message?: string;
  timestamp_unix_ms?: number;
}

/**
 * ConnectRPC client for apps/ai-gateway (packages/contracts/proto/ai_gateway/v1/gateway.proto).
 * Allows apps/backend to act as a lightweight Control Plane while offloading
 * high-concurrency SSE streaming, provider failover, and resumable event logs to Go.
 */
@Injectable()
export class AiGatewayClient {
  private readonly baseUrl: string;
  private readonly internalToken: string;

  constructor(private readonly config: ConfigService) {
    this.baseUrl = (this.config.get<string>("AI_GATEWAY_URL") || "").replace(
      /\/+$/,
      "",
    );
    this.internalToken =
      this.config.get<string>("AI_GATEWAY_INTERNAL_TOKEN") || "";
  }

  isEnabled(): boolean {
    return this.baseUrl.length > 0;
  }

  private headers(contentType = "application/json"): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": contentType };
    if (this.internalToken) {
      h["Authorization"] = `Bearer ${this.internalToken}`;
    }
    return h;
  }

  async complete(
    req: GatewayCompleteRequest,
    signal?: AbortSignal,
  ): Promise<GatewayCompleteResponse> {
    const res = await fetch(
      `${this.baseUrl}/ai_gateway.v1.AIGatewayService/Complete`,
      {
        method: "POST",
        headers: this.headers("application/json"),
        body: JSON.stringify(req),
        signal,
      },
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`ai-gateway Complete failed (${res.status}): ${text}`);
    }
    return (await res.json()) as GatewayCompleteResponse;
  }

  async *streamChat(
    req: GatewayStreamRequest,
    signal?: AbortSignal,
  ): AsyncGenerator<GatewayStreamEvent> {
    const payload = Buffer.from(JSON.stringify(req), "utf8");
    const envelope = Buffer.alloc(5 + payload.length);
    envelope[0] = 0x00;
    envelope.writeUInt32BE(payload.length, 1);
    payload.copy(envelope, 5);

    const res = await fetch(
      `${this.baseUrl}/ai_gateway.v1.AIGatewayService/StreamChat`,
      {
        method: "POST",
        headers: this.headers("application/connect+json"),
        body: envelope,
        signal,
      },
    );
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      throw new Error(`ai-gateway StreamChat failed (${res.status})`);
    }

    if (
      res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
      "application/connect+json"
    ) {
      await res.body.cancel();
      throw new Error("ai-gateway stream protocol error");
    }
    yield* readGatewayEvents(res.body.getReader());
  }

  async cancelStream(streamId: string): Promise<boolean> {
    if (!this.isEnabled()) return false;
    const res = await fetch(
      `${this.baseUrl}/ai_gateway.v1.AIGatewayService/CancelStream`,
      {
        method: "POST",
        headers: this.headers("application/json"),
        body: JSON.stringify({ stream_id: streamId }),
      },
    );
    if (!res.ok) return false;
    const data = (await res.json()) as { cancelled?: boolean };
    return Boolean(data.cancelled);
  }
}
