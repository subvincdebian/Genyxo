import { createHash } from "crypto";
import { Injectable, Logger, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, FindOptionsWhere } from "typeorm";
import { AuditLog } from "./entities/audit-log.entity";
import { AuditLogQueryDto } from "./dto/audit-log-query.dto";
import {
  SiemExportService,
  SiemExportTarget,
  SiemExportResult,
} from "./siem-export.service";

export const AUDIT_GENESIS_HASH = "0".repeat(64);

export function computeAuditEntryHash(entry: {
  prevHash: string;
  orgId?: string | null;
  sequenceNumber: number;
  actorId?: number | null;
  userId?: number | null;
  action: string;
  resource: string;
  resourceId?: string | null;
  status: string;
  newValues?: Record<string, any> | null;
}): string {
  const canonical = JSON.stringify({
    prevHash: entry.prevHash,
    orgId: entry.orgId ?? null,
    sequenceNumber: entry.sequenceNumber,
    actorId: entry.actorId ?? null,
    userId: entry.userId ?? null,
    action: entry.action,
    resource: entry.resource,
    resourceId: entry.resourceId ?? null,
    status: entry.status,
    newValues: entry.newValues ?? null,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectRepository(AuditLog)
    private readonly auditRepository: Repository<AuditLog>,
    @Optional()
    private readonly siemExportService?: SiemExportService,
  ) {}

  async forgetOld(now = new Date()) {
    const { affected } = await this.auditRepository
      .createQueryBuilder()
      .update(AuditLog)
      .set({ ipAddress: null, userAgent: null })
      .where("createdAt < :before AND ipAddress IS NOT NULL", {
        before: new Date(now.getTime() - 365 * 86_400_000),
      })
      .execute();
    return affected ?? 0;
  }

  /**
   * Append-only, hash-chained audit log recording.
   * Catches errors internally to prevent failing the primary user operation.
   */
  async record(entry: Partial<AuditLog>): Promise<AuditLog | null> {
    try {
      const orgId = entry.orgId ?? null;
      let prevHash = AUDIT_GENESIS_HASH;
      let sequenceNumber = 1;

      if (orgId && typeof this.auditRepository.findOne === "function") {
        const latest = await this.auditRepository.findOne({
          where: { orgId },
          order: { sequenceNumber: "DESC" },
        });
        if (latest) {
          prevHash = latest.entryHash || AUDIT_GENESIS_HASH;
          sequenceNumber = Number(latest.sequenceNumber || 0) + 1;
        }
      }

      const status = entry.status ?? "SUCCESS";
      const entryHash = computeAuditEntryHash({
        prevHash,
        orgId,
        sequenceNumber,
        actorId: entry.actorId ?? null,
        userId: entry.userId ?? null,
        action: entry.action ?? "UNKNOWN",
        resource: entry.resource ?? "unknown",
        resourceId: entry.resourceId ?? null,
        status,
        newValues: entry.newValues ?? null,
      });

      const log = this.auditRepository.create({
        status,
        ...entry,
        orgId,
        sequenceNumber,
        prevHash,
        entryHash,
      });
      return await this.auditRepository.save(log);
    } catch (err: any) {
      this.logger.error(
        `Failed to persist audit log [${entry.action ?? "UNKNOWN"}]: ${err.message}`,
        err.stack,
      );
      return null;
    }
  }

  /**
   * Verifies the cryptographic hash chain for an organization's audit logs.
   * Detects any tampering, modification, or deletion of historical entries.
   */
  async verifyChain(orgId: string): Promise<{
    valid: boolean;
    checkedCount: number;
    brokenAtSequence?: number;
  }> {
    const entries = await this.auditRepository.find({
      where: { orgId },
      order: { sequenceNumber: "ASC" },
    });

    let expectedPrevHash = AUDIT_GENESIS_HASH;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const expectedSeq = i + 1;
      if (Number(entry.sequenceNumber) !== expectedSeq) {
        return {
          valid: false,
          checkedCount: i + 1,
          brokenAtSequence: expectedSeq,
        };
      }
      if (entry.prevHash !== expectedPrevHash) {
        return {
          valid: false,
          checkedCount: i + 1,
          brokenAtSequence: expectedSeq,
        };
      }
      const recomputed = computeAuditEntryHash({
        prevHash: entry.prevHash,
        orgId: entry.orgId,
        sequenceNumber: expectedSeq,
        actorId: entry.actorId,
        userId: entry.userId,
        action: entry.action,
        resource: entry.resource,
        resourceId: entry.resourceId,
        status: entry.status,
        newValues: entry.newValues,
      });
      if (entry.entryHash !== recomputed) {
        return {
          valid: false,
          checkedCount: i + 1,
          brokenAtSequence: expectedSeq,
        };
      }
      expectedPrevHash = entry.entryHash;
    }

    return { valid: true, checkedCount: entries.length };
  }

  async exportToSiem(
    orgId: string,
    target: SiemExportTarget,
  ): Promise<SiemExportResult> {
    if (!this.siemExportService) {
      throw new Error("SiemExportService is not configured");
    }
    const entries = await this.auditRepository.find({
      where: { orgId },
      order: { sequenceNumber: "ASC" },
    });
    return this.siemExportService.exportBatch(entries, target);
  }

  /**
   * Fetches paginated audit logs with optional filtering.
   */
  async findAll(query: AuditLogQueryDto): Promise<{
    items: AuditLog[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
    const skip = (page - 1) * limit;

    const where: FindOptionsWhere<AuditLog> = {};

    if (query.action) where.action = query.action;
    if (query.actorId) where.actorId = query.actorId;
    if (query.userId) where.userId = query.userId;
    if (query.resource) where.resource = query.resource;
    if (query.status) where.status = query.status;

    const [items, total] = await this.auditRepository.findAndCount({
      where,
      order: { createdAt: "DESC" },
      skip,
      take: limit,
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findById(id: string): Promise<AuditLog | null> {
    return this.auditRepository.findOne({ where: { id } });
  }
}
