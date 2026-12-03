import { Injectable, Logger, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RedisService } from "@liaoliaots/nestjs-redis";
import { MailerService } from "@nestjs-modules/mailer";
import * as Sentry from "@sentry/node";
import axios from "axios";
import { hostname } from "os";

export type AlertSeverity = "critical" | "warning";
export type AlertDetails = Record<
  string,
  string | number | boolean | null | undefined
>;

export interface AlertInput {
  /** Stable id of the problem; repeats within the window are folded together. */
  key: string;
  severity: AlertSeverity;
  title: string;
  details?: AlertDetails;
  /** Minutes before the same key may alert again (default ALERT_DEDUPE_MINUTES or 15). */
  windowMinutes?: number;
}

export interface AlertResult {
  sent: boolean;
  suppressed: boolean;
  channels: Record<"telegram" | "email" | "sentry", "sent" | "failed" | "off">;
}

/**
 * Operational alerts for the team: Telegram, email and Sentry, whichever are
 * configured. An alert never throws and never blocks the caller's work; the
 * same problem alerts once per window and the next one reports how many
 * similar events were folded in. Details must never carry secrets, tokens or
 * customer contact data: order ids, statuses and short reasons only.
 */
@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);
  private readonly memory = new Map<
    string,
    { until: number; folded: number }
  >();

  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly mailer?: MailerService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  channels() {
    return {
      telegram: Boolean(
        this.config.get("ALERT_TELEGRAM_BOT_TOKEN") &&
        this.config.get("ALERT_TELEGRAM_CHAT_ID"),
      ),
      email: Boolean(this.config.get("ALERT_EMAIL") && this.mailer),
      sentry: Boolean(process.env.SENTRY_DSN),
    };
  }

  async alert(input: AlertInput): Promise<AlertResult> {
    const result: AlertResult = {
      sent: false,
      suppressed: false,
      channels: { telegram: "off", email: "off", sentry: "off" },
    };
    try {
      const windowMs =
        Math.max(
          1,
          input.windowMinutes ??
            (Number(this.config.get("ALERT_DEDUPE_MINUTES")) || 15),
        ) * 60_000;
      const folded = await this.claim(input.key, windowMs);
      if (folded === null) {
        result.suppressed = true;
        return result;
      }
      const environment =
        this.config.get<string>("ALERT_ENVIRONMENT") ||
        process.env.NODE_ENV ||
        "development";
      const details: AlertDetails = {
        ...input.details,
        environment,
        host: process.env.VERCEL ? "vercel" : hostname(),
        ...(folded > 0 ? { "similar since last alert": folded } : {}),
      };
      const log = `${input.severity.toUpperCase()} ${input.title} ${JSON.stringify(details)}`;
      if (input.severity === "critical") this.logger.error(log);
      else this.logger.warn(log);

      const channels = this.channels();
      await Promise.all([
        channels.telegram
          ? this.telegram(input, details).then(
              () => (result.channels.telegram = "sent"),
              () => (result.channels.telegram = "failed"),
            )
          : null,
        channels.email
          ? this.email(input, details).then(
              () => (result.channels.email = "sent"),
              () => (result.channels.email = "failed"),
            )
          : null,
        channels.sentry
          ? Promise.resolve(this.sentry(input, details)).then(
              () => (result.channels.sentry = "sent"),
              () => (result.channels.sentry = "failed"),
            )
          : null,
      ]);
      result.sent = Object.values(result.channels).includes("sent");
      const failed = Object.entries(result.channels).filter(
        ([, state]) => state === "failed",
      );
      if (failed.length)
        this.logger.error(
          `Alert delivery failed: ${failed.map(([name]) => name).join(", ")}`,
        );
    } catch (error) {
      this.logger.error(
        `Alert "${input.key}" could not be processed: ${error instanceof Error ? error.message : "unknown"}`,
      );
    }
    return result;
  }

  /**
   * Returns how many alerts of this key were folded since the last one sent,
   * or null when one was sent within the window (this one is folded too).
   */
  private async claim(key: string, windowMs: number): Promise<number | null> {
    const id = `alert:${key.replace(/[^\w:.-]/g, "_").slice(0, 120)}`;
    const client = this.redisClient();
    if (client) {
      try {
        const fresh = await client.set(id, "1", "PX", windowMs, "NX");
        if (fresh !== "OK") {
          await client
            .multi()
            .incr(`${id}:folded`)
            .pexpire(`${id}:folded`, windowMs * 4)
            .exec();
          return null;
        }
        const folded = Number(await client.getdel(`${id}:folded`)) || 0;
        return folded;
      } catch {
        // Redis down: fall back to this instance's memory.
      }
    }
    const now = Date.now();
    const entry = this.memory.get(id);
    if (entry && entry.until > now) {
      entry.folded++;
      return null;
    }
    this.memory.set(id, { until: now + windowMs, folded: 0 });
    return entry?.folded ?? 0;
  }

  private redisClient() {
    try {
      return this.redis?.getOrThrow() ?? null;
    } catch {
      return null;
    }
  }

  private lines(details: AlertDetails) {
    return Object.entries(details)
      .filter(
        ([, value]) => value !== undefined && value !== null && value !== "",
      )
      .map(([name, value]) => [name, String(value).slice(0, 300)] as const);
  }

  private async telegram(input: AlertInput, details: AlertDetails) {
    const token = this.config.get<string>("ALERT_TELEGRAM_BOT_TOKEN")!;
    const chat = this.config.get<string>("ALERT_TELEGRAM_CHAT_ID")!;
    const icon = input.severity === "critical" ? "🔴" : "🟠";
    const text = [
      `${icon} <b>${escape(input.title)}</b>`,
      ...this.lines(details).map(
        ([name, value]) => `<b>${escape(name)}:</b> ${escape(value)}`,
      ),
    ].join("\n");
    await axios.post(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        chat_id: chat,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      },
      { timeout: 8000 },
    );
  }

  private async email(input: AlertInput, details: AlertDetails) {
    const rows = this.lines(details)
      .map(
        ([name, value]) =>
          `<tr><td style="padding:4px 12px 4px 0;color:#5d6d67">${escape(name)}</td><td style="padding:4px 0">${escape(value)}</td></tr>`,
      )
      .join("");
    await this.mailer!.sendMail({
      to: this.config.get<string>("ALERT_EMAIL"),
      subject: `[Genyxo ${input.severity}] ${input.title}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:620px;padding:20px;color:#12231d"><h2 style="margin:0 0 12px;font-size:18px">${escape(input.title)}</h2><table style="border-collapse:collapse;font-size:14px">${rows}</table></div>`,
      text: [
        input.title,
        "",
        ...this.lines(details).map(([name, value]) => `${name}: ${value}`),
      ].join("\n"),
    });
  }

  private sentry(input: AlertInput, details: AlertDetails) {
    Sentry.captureMessage(input.title, {
      level: input.severity === "critical" ? "error" : "warning",
      tags: { alert: input.key },
      extra: details,
    });
  }
}

function escape(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
