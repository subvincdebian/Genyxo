import { Logger } from "@nestjs/common";
import type { UsageEventRecord, FunnelEventRecord } from "./clickhouse.service";

export const ANALYTICS_SUBJECTS = {
  USAGE_EVENTS: "analytics.usage.events",
  FUNNEL_EVENTS: "analytics.funnel.events",
  DLQ: "analytics.dlq",
} as const;

export interface JetStreamMessage {
  subject: string;
  data: Uint8Array;
  redeliveryCount: number;
  ack(): void;
  nak(delayMs?: number): void;
}

export interface JetStreamTransport {
  publish(subject: string, payload: Uint8Array): Promise<void>;
}

export interface ClickHouseBatchSink {
  insertUsageBatch(events: UsageEventRecord[]): Promise<void>;
  insertFunnelBatch(events: FunnelEventRecord[]): Promise<void>;
}

/**
 * Zero-loss NATS JetStream -> ClickHouse pipeline.
 * - Publishers emit usage/funnel events to JetStream subjects.
 * - Consumer batches messages, flushes to ClickHouse, and acks ONLY after durable insert.
 * - Failed messages are nakked with exponential backoff and routed to DLQ after maxRetries.
 */
export class NatsClickHousePipeline {
  private readonly logger = new Logger(NatsClickHousePipeline.name);
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();

  constructor(
    private readonly transport: JetStreamTransport,
    private readonly sink: ClickHouseBatchSink,
    private readonly maxRetries = 5,
  ) {}

  async publishUsageEvent(event: UsageEventRecord): Promise<void> {
    const payload = this.encoder.encode(JSON.stringify(event));
    await this.transport.publish(ANALYTICS_SUBJECTS.USAGE_EVENTS, payload);
  }

  async publishFunnelEvent(event: FunnelEventRecord): Promise<void> {
    const payload = this.encoder.encode(JSON.stringify(event));
    await this.transport.publish(ANALYTICS_SUBJECTS.FUNNEL_EVENTS, payload);
  }

  async processBatch(messages: JetStreamMessage[]): Promise<{
    acked: number;
    nakked: number;
    dlq: number;
  }> {
    if (messages.length === 0) {
      return { acked: 0, nakked: 0, dlq: 0 };
    }

    const usageMsgs: Array<{
      msg: JetStreamMessage;
      record: UsageEventRecord;
    }> = [];
    const funnelMsgs: Array<{
      msg: JetStreamMessage;
      record: FunnelEventRecord;
    }> = [];
    let dlqCount = 0;

    for (const msg of messages) {
      try {
        const parsed = JSON.parse(this.decoder.decode(msg.data)) as Record<
          string,
          unknown
        >;
        if (msg.subject === ANALYTICS_SUBJECTS.USAGE_EVENTS) {
          usageMsgs.push({
            msg,
            record: parsed as unknown as UsageEventRecord,
          });
        } else if (msg.subject === ANALYTICS_SUBJECTS.FUNNEL_EVENTS) {
          funnelMsgs.push({
            msg,
            record: parsed as unknown as FunnelEventRecord,
          });
        } else {
          msg.ack();
        }
      } catch (parseErr) {
        this.logger.warn(
          `Malformed analytics event on ${msg.subject}; routing to DLQ`,
        );
        await this.sendToDlq(msg, parseErr);
        msg.ack();
        dlqCount += 1;
      }
    }

    let acked = 0;
    let nakked = 0;

    if (usageMsgs.length > 0) {
      const res = await this.flushGroup(
        usageMsgs.map((u) => u.msg),
        () => this.sink.insertUsageBatch(usageMsgs.map((u) => u.record)),
      );
      acked += res.acked;
      nakked += res.nakked;
      dlqCount += res.dlq;
    }

    if (funnelMsgs.length > 0) {
      const res = await this.flushGroup(
        funnelMsgs.map((f) => f.msg),
        () => this.sink.insertFunnelBatch(funnelMsgs.map((f) => f.record)),
      );
      acked += res.acked;
      nakked += res.nakked;
      dlqCount += res.dlq;
    }

    return { acked, nakked, dlq: dlqCount };
  }

  private async flushGroup(
    msgs: JetStreamMessage[],
    insertFn: () => Promise<void>,
  ): Promise<{ acked: number; nakked: number; dlq: number }> {
    try {
      await insertFn();
      for (const msg of msgs) {
        msg.ack();
      }
      return { acked: msgs.length, nakked: 0, dlq: 0 };
    } catch (err) {
      let nakked = 0;
      let dlq = 0;
      for (const msg of msgs) {
        if (msg.redeliveryCount >= this.maxRetries) {
          await this.sendToDlq(msg, err);
          msg.ack();
          dlq += 1;
        } else {
          const backoffMs = Math.min(30_000, 1000 * 2 ** msg.redeliveryCount);
          msg.nak(backoffMs);
          nakked += 1;
        }
      }
      return { acked: 0, nakked, dlq };
    }
  }

  private async sendToDlq(
    msg: JetStreamMessage,
    error: unknown,
  ): Promise<void> {
    const dlqEnvelope = {
      originalSubject: msg.subject,
      redeliveryCount: msg.redeliveryCount,
      error: error instanceof Error ? error.message : String(error),
      failedAt: new Date().toISOString(),
      rawPayload: this.decoder.decode(msg.data),
    };
    await this.transport.publish(
      ANALYTICS_SUBJECTS.DLQ,
      this.encoder.encode(JSON.stringify(dlqEnvelope)),
    );
  }
}
