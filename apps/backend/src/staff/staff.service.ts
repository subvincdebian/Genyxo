import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import type { EntityManager, Repository } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import { NotificationsService } from "../notifications/notifications.service";
import { Role } from "../users/role.enum";
import { User } from "../users/user.entity";
import { UsersService } from "../users/users.service";
import { StaffAccess } from "./staff-access.service";
import { StaffMember, type StaffStatus } from "./staff-member.entity";
import type { StaffActor } from "./staff.guard";
import {
  keepsAdminRole,
  mayManage,
  permissionsOf,
  type StaffRole,
} from "./staff-roles";

interface Change {
  action: AuditAction;
  role: StaffRole | null;
  status: StaffStatus;
}

@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    @InjectRepository(StaffMember)
    private readonly members: Repository<StaffMember>,
    private readonly access: StaffAccess,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async session(actor: StaffActor) {
    const [member, user, pass] = await Promise.all([
      this.members.findOneOrFail({
        where: { userId: actor.userId },
        select: { id: true, totpConfirmedAt: true },
      }),
      this.members.manager.findOneOrFail(User, {
        where: { id: actor.userId },
        select: ["id", "name", "email"],
      }),
      this.access.pass(actor),
    ]);
    return {
      userId: actor.userId,
      name: user.name ?? user.email,
      email: user.email,
      role: actor.role,
      permissions: permissionsOf(actor.role),
      step: !member.totpConfirmedAt ? "setup" : pass ? "open" : "code",
      openUntil: pass?.until ?? null,
      freshUntil: pass?.freshUntil ?? null,
    };
  }

  async team() {
    const rows = await this.members.find({
      relations: { user: true },
      select: {
        id: true,
        userId: true,
        role: true,
        status: true,
        addedBy: true,
        totpConfirmedAt: true,
        createdAt: true,
        lastSeenAt: true,
        user: { id: true, email: true, name: true },
      },
      order: { id: "ASC" },
    });
    return rows.map(({ user, totpConfirmedAt, ...row }) => ({
      ...row,
      name: user?.name ?? null,
      email: user?.email ?? "",
      secondStep: Boolean(totpConfirmedAt),
    }));
  }

  async add(actor: StaffActor, email: string, role: StaffRole) {
    this.assertManages(actor, role);
    const user = await this.members.manager.findOne(User, {
      where: { email: email.trim().toLowerCase() },
      select: ["id", "name", "isEmailVerified"],
    });
    if (!user?.isEmailVerified)
      throw new NotFoundException(
        "There is no confirmed account with this email.",
      );
    await this.members.manager.transaction(async (manager) => {
      const existing = await manager.findOne(StaffMember, {
        where: { userId: user.id },
        select: { id: true },
      });
      if (existing)
        throw new ConflictException("This person is already on the team.");
      await manager.insert(StaffMember, {
        userId: user.id,
        role,
        status: "active",
        addedBy: actor.userId,
      });
      await this.syncAccountRole(manager, user.id, role, "active");
    });
    await this.settled(actor, user.id, AuditAction.STAFF_ADDED, null, {
      role,
    });
    await this.tell(
      user.id,
      "You were added to the Genyxo team",
      `Your role is ${role}. Open the team portal and set up the second step to begin.`,
    );
  }

  async changeRole(actor: StaffActor, userId: number, role: StaffRole) {
    this.assertManages(actor, role);
    await this.change(actor, userId, (member) => ({
      action: AuditAction.STAFF_ROLE_CHANGED,
      role,
      status: member.status,
    }));
    await this.tell(
      userId,
      "Your team role changed",
      `Your role is now ${role}. Sign in to the team portal again.`,
    );
  }

  suspend(actor: StaffActor, userId: number) {
    return this.change(actor, userId, (member) => ({
      action: AuditAction.STAFF_SUSPENDED,
      role: member.role,
      status: "suspended",
    }));
  }

  restore(actor: StaffActor, userId: number) {
    return this.change(actor, userId, (member) => ({
      action: AuditAction.STAFF_RESTORED,
      role: member.role,
      status: "active",
    }));
  }

  remove(actor: StaffActor, userId: number) {
    return this.change(actor, userId, () => ({
      action: AuditAction.STAFF_REMOVED,
      role: null,
      status: "suspended",
    }));
  }

  async resetSecondStep(actor: StaffActor, userId: number) {
    if (actor.role !== "owner")
      throw new ForbiddenException("Only an owner can do this.");
    if (actor.userId === userId)
      throw new BadRequestException(
        "Ask another owner, or use a recovery code.",
      );
    const member = await this.members.findOne({ where: { userId } });
    if (!member) throw new NotFoundException("This person is not on the team.");
    await this.members.save({
      id: member.id,
      totpSecret: null,
      totpConfirmedAt: null,
      totpLastStep: 0,
      recoveryCodes: null,
      accessVersion: member.accessVersion + 1,
    });
    await this.settled(
      actor,
      userId,
      AuditAction.STAFF_SECOND_STEP_RESET,
      null,
      null,
    );
    await this.tell(
      userId,
      "Your second step was reset",
      "An owner reset the second step of your team account. Set it up again when you open the portal.",
    );
  }

  private assertManages(actor: StaffActor, role: StaffRole) {
    if (!mayManage(actor.role, role))
      throw new ForbiddenException(
        "Only an owner can manage owners and administrators.",
      );
  }

  private async change(
    actor: StaffActor,
    userId: number,
    next: (member: StaffMember) => Change,
  ) {
    const { before, change } = await this.members.manager.transaction(
      async (manager) => {
        const owners = await manager.find(StaffMember, {
          where: { role: "owner", status: "active" },
          select: { id: true, userId: true },
          order: { id: "ASC" },
          lock: { mode: "pessimistic_write" },
        });
        const member = await manager.findOne(StaffMember, {
          where: { userId },
          lock: { mode: "pessimistic_write" },
        });
        if (!member)
          throw new NotFoundException("This person is not on the team.");
        this.assertManages(actor, member.role);
        const change = next(member);
        const wasOwner = member.role === "owner" && member.status === "active";
        const staysOwner =
          change.role === "owner" && change.status === "active";
        if (
          wasOwner &&
          !staysOwner &&
          !owners.some((owner) => owner.userId !== userId)
        )
          throw new ConflictException(
            "This is the last active owner. Make somebody else an owner first.",
          );
        if (change.role === null) await manager.delete(StaffMember, member.id);
        else
          await manager.update(StaffMember, member.id, {
            role: change.role,
            status: change.status,
            accessVersion: member.accessVersion + 1,
          });
        await this.syncAccountRole(manager, userId, change.role, change.status);
        return {
          before: { role: member.role, status: member.status },
          change,
        };
      },
    );
    await this.settled(actor, userId, change.action, before, {
      role: change.role,
      status: change.status,
    });
  }

  private async syncAccountRole(
    manager: EntityManager,
    userId: number,
    role: StaffRole | null,
    status: StaffStatus,
  ) {
    await manager.update(User, userId, {
      role:
        role && status === "active" && keepsAdminRole(role)
          ? Role.ADMIN
          : Role.USER,
    });
  }

  private async settled(
    actor: StaffActor,
    userId: number,
    action: AuditAction,
    oldValues: Record<string, unknown> | null,
    newValues: Record<string, unknown> | null,
  ) {
    await this.users.invalidateUserCache(userId);
    await this.audit.record({
      action,
      actorId: actor.userId,
      userId,
      resource: "staff_members",
      resourceId: String(userId),
      oldValues,
      newValues,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }

  private async tell(userId: number, title: string, message: string) {
    await this.notifications
      .notify(userId, { category: "security", title, message })
      .catch(() => this.logger.warn("A team notice was not sent"));
  }
}
