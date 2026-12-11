import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from "typeorm";

export enum OrgPlan {
  FREE = "free",
  TEAM = "team",
  ENTERPRISE = "enterprise",
}

@Entity("organizations")
export class Organization {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "varchar", length: 160 })
  name!: string;

  @Column({ type: "varchar", length: 100, unique: true })
  slug!: string;

  @Index()
  @Column({ type: "varchar", length: 255, nullable: true })
  domain?: string | null;

  @Column({ type: "boolean", default: false })
  domainVerified!: boolean;

  @Column({ type: "varchar", length: 128, nullable: true })
  domainVerificationToken?: string | null;

  @Column({ type: "varchar", length: 32, default: OrgPlan.ENTERPRISE })
  plan!: OrgPlan;

  /**
   * Zero Data Retention (ZDR): when true, prompts, responses, and sensitive
   * payloads MUST NOT be written to DB, cache, Recall, or logs.
   */
  @Column({ type: "boolean", default: false })
  zdrEnabled!: boolean;

  /**
   * Optional BYOK KMS Key ARN / Resource Name (AWS KMS or GCP KMS)
   * used for envelope encryption of tenant data at rest.
   */
  @Column({ type: "varchar", length: 512, nullable: true })
  byokKmsKeyArn?: string | null;

  @Column({ type: "boolean", default: false })
  ssoEnforced!: boolean;

  @Column({ type: "json", nullable: true })
  siemConfig?: {
    provider: "datadog" | "splunk" | "s3";
    endpoint?: string;
    bucket?: string;
    prefix?: string;
    enabled: boolean;
  } | null;

  @Column({ type: "json", nullable: true })
  settings?: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
