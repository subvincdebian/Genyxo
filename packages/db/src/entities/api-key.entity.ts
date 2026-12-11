import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from "typeorm";

@Entity("api_keys")
@Index(["orgId", "revokedAt"])
export class ApiKey {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Index()
  @Column({ name: "org_id", type: "uuid" })
  orgId!: string;

  @Index()
  @Column({ name: "workspace_id", type: "uuid", nullable: true })
  workspaceId?: string | null;

  @Column({ name: "created_by_user_id", type: "int" })
  createdByUserId!: number;

  @Column({ type: "varchar", length: 160 })
  name!: string;

  /**
   * Publicly visible prefix, e.g. "gx_live_a1b2c3d4"
   */
  @Index()
  @Column({ name: "key_prefix", type: "varchar", length: 32 })
  keyPrefix!: string;

  /**
   * SHA-256 hex digest of the full API key. Raw key is never stored.
   */
  @Column({ name: "key_hash", type: "varchar", length: 64, unique: true })
  keyHash!: string;

  /**
   * Scoped permissions granted to this key (e.g. ["chat:write", "workspaces:read"])
   */
  @Column({ type: "json" })
  scopes!: string[];

  /**
   * Maximum spend allowed in USD cents (null = unlimited)
   */
  @Column({ name: "spend_limit_cents", type: "int", nullable: true })
  spendLimitCents?: number | null;

  @Column({ name: "spent_cents", type: "int", default: 0 })
  spentCents!: number;

  /**
   * Per-key rate limit in requests per minute (null = org default)
   */
  @Column({ name: "rate_limit_rpm", type: "int", nullable: true })
  rateLimitRpm?: number | null;

  @Column({ name: "expires_at", type: "datetime", nullable: true })
  expiresAt?: Date | null;

  @Column({ name: "revoked_at", type: "datetime", nullable: true })
  revokedAt?: Date | null;

  @Column({ name: "last_used_at", type: "datetime", nullable: true })
  lastUsedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
