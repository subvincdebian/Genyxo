import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { createHash } from "node:crypto";
import { LessThan, type Repository } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import { SignInAttempts } from "../auth/sign-in-attempts";
import { open, seal } from "../billing/field-crypto";
import { RedisCacheService } from "../common/redis-cache.service";
import { User } from "../users/user.entity";
import { StaffAccess } from "./staff-access.service";
import { StaffMember } from "./staff-member.entity";
import type { StaffActor } from "./staff.guard";
import {
  inGroups,
  matchingStep,
  newRecoveryCode,
  newTotpSecret,
  plainRecoveryCode,
  toBase32,
  totpUri,
} from "./totp";

const RECOVERY_CODES = 10;
const context = (userId: number) => `staff-totp:${userId}`;
const digest = (code: string) =>
  createHash("sha256").update(code.replaceAll("-", "")).digest("hex");

@Injectable()
export class SecondStep {
  private readonly attempts: SignInAttempts;

  constructor(
    @InjectRepository(StaffMember)
    private readonly members: Repository<StaffMember>,
    private readonly access: StaffAccess,
    private readonly audit: AuditService,
    cache: RedisCacheService,
  ) {
    this.attempts = new SignInAttempts(cache);
  }

  private secrets(userId: number) {
    return this.members.findOneOrFail({
      where: { userId },
      select: {
        id: true,
        userId: true,
        totpSecret: true,
        totpConfirmedAt: true,
      },
    });
  }

  private record(
    actor: StaffActor,
    action: AuditAction,
    status: "SUCCESS" | "FAILURE" = "SUCCESS",
  ) {
    return this.audit.record({
      action,
      actorId: actor.userId,
      userId: actor.userId,
      resource: "staff_members",
      resourceId: String(actor.userId),
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      status,
    });
  }

  async begin(actor: StaffActor) {
    const member = await this.secrets(actor.userId);
    if (member.totpConfirmedAt)
      throw new ConflictException("The second step is already set up.");
    const user = await this.members.manager.findOneOrFail(User, {
      where: { id: actor.userId },
      select: ["id", "email"],
    });
    const secret = newTotpSecret();
    await this.members.update(
      { id: member.id },
      {
        totpSecret: seal(secret.toString("base64"), context(actor.userId)),
        totpLastStep: 0,
      },
    );
    return {
      key: inGroups(toBase32(secret)),
      link: totpUri(secret, user.email),
    };
  }

  async confirm(actor: StaffActor, code: string) {
    const member = await this.secrets(actor.userId);
    if (member.totpConfirmedAt)
      throw new ConflictException("The second step is already set up.");
    await this.accept(actor, member, code, false);
    const codes = await this.issueCodes(member.id, {
      totpConfirmedAt: new Date(),
    });
    await this.record(actor, AuditAction.STAFF_SECOND_STEP_SET);
    await this.access.grant(actor);
    return { recoveryCodes: codes };
  }

  async enter(actor: StaffActor, code: string) {
    const member = await this.secrets(actor.userId);
    if (!member.totpConfirmedAt)
      throw new BadRequestException("Set up the second step first.");
    await this.accept(actor, member, code, true);
    await this.access.grant(actor);
    await this.record(actor, AuditAction.STAFF_ENTERED);
  }

  async renewCodes(actor: StaffActor) {
    const member = await this.secrets(actor.userId);
    const recoveryCodes = await this.issueCodes(member.id);
    await this.record(actor, AuditAction.STAFF_RECOVERY_CODES_RENEWED);
    return { recoveryCodes };
  }

  private async issueCodes(id: number, extra: Partial<StaffMember> = {}) {
    const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
    await this.members.save({
      id,
      ...extra,
      recoveryCodes: codes.map(digest),
    });
    return codes;
  }

  private async accept(
    actor: StaffActor,
    member: StaffMember,
    code: string,
    recovery: boolean,
  ) {
    const subject = `staff-code:${actor.userId}`;
    await this.attempts.check(subject);
    const given = code.trim();
    const spare = recovery ? plainRecoveryCode(given) : null;
    const accepted = spare
      ? await this.spendRecoveryCode(actor, spare)
      : await this.spendTotp(member, given.replace(/\s/g, ""));
    if (!accepted) {
      await this.attempts.failed(subject);
      await this.record(actor, AuditAction.STAFF_CODE_REJECTED, "FAILURE");
      throw new BadRequestException(
        "This code is wrong or was already used. Wait for the next one.",
      );
    }
    await this.attempts.passed(subject);
  }

  private async spendTotp(member: StaffMember, code: string) {
    if (!member.totpSecret) return false;
    const secret = Buffer.from(
      open<string>(member.totpSecret, context(member.userId)),
      "base64",
    );
    const step = matchingStep(secret, code, Date.now());
    if (step === null) return false;
    const { affected } = await this.members.update(
      { id: member.id, totpLastStep: LessThan(step) },
      { totpLastStep: step },
    );
    return affected === 1;
  }

  private async spendRecoveryCode(actor: StaffActor, code: string) {
    const spent = await this.members.manager.transaction(async (manager) => {
      const row = await manager.findOne(StaffMember, {
        where: { userId: actor.userId },
        select: { id: true, recoveryCodes: true },
        lock: { mode: "pessimistic_write" },
      });
      const wanted = digest(code);
      if (!row?.recoveryCodes?.includes(wanted)) return false;
      await manager.save(StaffMember, {
        id: row.id,
        recoveryCodes: row.recoveryCodes.filter((item) => item !== wanted),
      });
      return true;
    });
    if (spent) await this.record(actor, AuditAction.STAFF_RECOVERY_CODE_USED);
    return spent;
  }
}
