import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from "typeorm";

export enum AuditAction {
  // Auth
  AUTH_LOGIN = "AUTH_LOGIN",
  AUTH_LOGOUT = "AUTH_LOGOUT",
  AUTH_PASSWORD_CHANGE = "AUTH_PASSWORD_CHANGE",
  AUTH_PASSWORD_RESET = "AUTH_PASSWORD_RESET",

  // Administration & Roles
  USER_ROLE_UPDATED = "USER_ROLE_UPDATED",
  USER_PROFILE_UPDATED = "USER_PROFILE_UPDATED",
  USER_BLOCKED = "USER_BLOCKED",
  USER_UNBLOCKED = "USER_UNBLOCKED",
  USER_SIGNED_OUT = "USER_SIGNED_OUT",
  STAFF_ADDED = "STAFF_ADDED",
  STAFF_ROLE_CHANGED = "STAFF_ROLE_CHANGED",
  STAFF_SUSPENDED = "STAFF_SUSPENDED",
  STAFF_RESTORED = "STAFF_RESTORED",
  STAFF_REMOVED = "STAFF_REMOVED",
  STAFF_ENTERED = "STAFF_ENTERED",
  STAFF_CODE_REJECTED = "STAFF_CODE_REJECTED",
  STAFF_SECOND_STEP_SET = "STAFF_SECOND_STEP_SET",
  STAFF_SECOND_STEP_RESET = "STAFF_SECOND_STEP_RESET",
  STAFF_RECOVERY_CODE_USED = "STAFF_RECOVERY_CODE_USED",
  STAFF_RECOVERY_CODES_RENEWED = "STAFF_RECOVERY_CODES_RENEWED",
  SPEND_LIMIT_CHANGED = "SPEND_LIMIT_CHANGED",
  ALERT_TESTED = "ALERT_TESTED",
  DATA_EXPORTED = "DATA_EXPORTED",

  // Financial & Credits
  CREDITS_MANUAL_ADD = "CREDITS_MANUAL_ADD",
  TRANSACTION_APPROVED = "TRANSACTION_APPROVED",
  TRANSACTION_DECLINED = "TRANSACTION_DECLINED",
  TRANSACTION_CREATED = "TRANSACTION_CREATED",

  // Support
  TICKET_RESOLVED = "TICKET_RESOLVED",
  TICKET_ANSWERED = "TICKET_ANSWERED",
  TICKET_UPDATED = "TICKET_UPDATED",

  // Enterprise B2B (Phase 7)
  ORG_CREATED = "ORG_CREATED",
  ORG_DOMAIN_VERIFIED = "ORG_DOMAIN_VERIFIED",
  ORG_ZDR_UPDATED = "ORG_ZDR_UPDATED",
  ORG_MEMBER_UPDATED = "ORG_MEMBER_UPDATED",
  WORKSPACE_CREATED = "WORKSPACE_CREATED",
  API_KEY_CREATED = "API_KEY_CREATED",
  API_KEY_REVOKED = "API_KEY_REVOKED",
  SSO_CONFIGURED = "SSO_CONFIGURED",
  SSO_LOGIN = "SSO_LOGIN",
  SCIM_USER_PROVISIONED = "SCIM_USER_PROVISIONED",
  SCIM_USER_DEACTIVATED = "SCIM_USER_DEACTIVATED",
  AUDIT_SIEM_EXPORTED = "AUDIT_SIEM_EXPORTED",
}

@Entity("audit_logs")
@Index(["actorId", "createdAt"])
@Index(["userId", "createdAt"])
@Index(["action", "createdAt"])
export class AuditLog {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Index()
  @Column({ name: "org_id", type: "varchar", length: 36, nullable: true })
  orgId?: string | null;

  @Column({ name: "sequence_number", type: "bigint", nullable: true })
  sequenceNumber?: number | null;

  @Column({ name: "prev_hash", type: "varchar", length: 64, nullable: true })
  prevHash?: string | null;

  @Column({ name: "entry_hash", type: "varchar", length: 64, nullable: true })
  entryHash?: string | null;

  @Index()
  @Column({ type: "int", nullable: true })
  actorId?: number | null;

  @Index()
  @Column({ type: "int", nullable: true })
  userId?: number | null;

  @Index()
  @Column({ type: "varchar", length: 100 })
  action!: string;

  @Column({ type: "varchar", length: 100 })
  resource!: string;

  @Column({ type: "varchar", length: 255, nullable: true })
  resourceId?: string | null;

  @Column({ type: "json", nullable: true })
  oldValues?: Record<string, any> | null;

  @Column({ type: "json", nullable: true })
  newValues?: Record<string, any> | null;

  @Column({ type: "varchar", length: 64, nullable: true })
  ipAddress?: string | null;

  @Column({ type: "varchar", length: 512, nullable: true })
  userAgent?: string | null;

  @Column({ type: "varchar", length: 32, default: "SUCCESS" })
  status!: "SUCCESS" | "FAILURE";

  @Column({ type: "text", nullable: true })
  errorMessage?: string | null;

  @Column({ type: "json", nullable: true })
  metadata?: Record<string, any> | null;

  @Index()
  @CreateDateColumn({ type: Date, precision: 6 })
  createdAt!: Date;
}
