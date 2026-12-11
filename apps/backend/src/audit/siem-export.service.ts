import { Injectable, Logger } from "@nestjs/common";
import { AuditLog } from "./entities/audit-log.entity";

export type SiemProvider = "datadog" | "splunk" | "s3";

export interface SiemExportTarget {
  provider: SiemProvider;
  endpoint?: string;
  apiKey?: string;
  bucket?: string;
  prefix?: string;
}

export interface SiemExportResult {
  provider: SiemProvider;
  exportedCount: number;
  ndjsonBytes: number;
  destination: string;
}

@Injectable()
export class SiemExportService {
  private readonly logger = new Logger(SiemExportService.name);

  formatNdjson(logs: AuditLog[]): string {
    return logs
      .map((entry) =>
        JSON.stringify({
          id: entry.id,
          orgId: entry.orgId ?? null,
          sequenceNumber: entry.sequenceNumber ?? null,
          prevHash: entry.prevHash ?? null,
          entryHash: entry.entryHash ?? null,
          actorId: entry.actorId ?? null,
          userId: entry.userId ?? null,
          action: entry.action,
          resource: entry.resource,
          resourceId: entry.resourceId ?? null,
          status: entry.status,
          ipAddress: entry.ipAddress ?? null,
          metadata: entry.metadata ?? null,
          createdAt: entry.createdAt,
        }),
      )
      .join("\n");
  }

  async exportBatch(
    logs: AuditLog[],
    target: SiemExportTarget,
    transport?: (
      url: string,
      init: { method: string; headers: Record<string, string>; body: string },
    ) => Promise<{ ok: boolean; status: number }>,
  ): Promise<SiemExportResult> {
    const ndjson = this.formatNdjson(logs);
    const bytes = Buffer.byteLength(ndjson, "utf8");
    const send =
      transport ??
      (async (url, init) => {
        const res = await fetch(url, init);
        return { ok: res.ok, status: res.status };
      });

    if (target.provider === "datadog") {
      const url =
        target.endpoint || "https://http-intake.logs.datadoghq.com/api/v2/logs";
      const res = await send(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "DD-API-KEY": target.apiKey || "",
        },
        body: JSON.stringify(logs),
      });
      if (!res.ok) {
        throw new Error(`Datadog SIEM export failed with HTTP ${res.status}`);
      }
      return {
        provider: "datadog",
        exportedCount: logs.length,
        ndjsonBytes: bytes,
        destination: url,
      };
    }

    if (target.provider === "splunk") {
      const url =
        target.endpoint ||
        "https://splunk-hec.internal/services/collector/event";
      const splunkBody = logs
        .map((e) => JSON.stringify({ sourcetype: "genyxo:audit", event: e }))
        .join("\n");
      const res = await send(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Splunk ${target.apiKey || ""}`,
        },
        body: splunkBody,
      });
      if (!res.ok) {
        throw new Error(`Splunk HEC export failed with HTTP ${res.status}`);
      }
      return {
        provider: "splunk",
        exportedCount: logs.length,
        ndjsonBytes: Buffer.byteLength(splunkBody, "utf8"),
        destination: url,
      };
    }

    // S3 NDJSON export
    const key = `${target.prefix || "audit-logs"}/${new Date().toISOString().slice(0, 10)}/${Date.now()}.ndjson`;
    const destination = `s3://${target.bucket || "genyxo-audit-archive"}/${key}`;
    if (target.endpoint) {
      const res = await send(target.endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/x-ndjson" },
        body: ndjson,
      });
      if (!res.ok) {
        throw new Error(`S3 SIEM export failed with HTTP ${res.status}`);
      }
    } else {
      this.logger.log(
        `Prepared ${logs.length} audit entries (${bytes} bytes) for ${destination}`,
      );
    }

    return {
      provider: "s3",
      exportedCount: logs.length,
      ndjsonBytes: bytes,
      destination,
    };
  }
}
