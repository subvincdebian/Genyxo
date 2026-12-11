import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from "typeorm";

export enum OrgRole {
  OWNER = "owner",
  ADMIN = "admin",
  MEMBER = "member",
  BILLING_ADMIN = "billing_admin",
  AUDITOR = "auditor",
}

@Entity("org_memberships")
@Index(["orgId", "userId"], { unique: true })
@Index(["orgId", "role"])
export class OrgMembership {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Index()
  @Column({ name: "org_id", type: "uuid" })
  orgId!: string;

  @Index()
  @Column({ name: "user_id", type: "int" })
  userId!: number;

  @Column({ type: "varchar", length: 32, default: OrgRole.MEMBER })
  role!: OrgRole;

  @Column({ type: "boolean", default: true })
  active!: boolean;

  @Index()
  @Column({ name: "scim_external_id", type: "varchar", length: 255, nullable: true })
  scimExternalId?: string | null;

  /**
   * Optional ABAC attributes (department, clearanceLevel, allowedWorkspaceIds, etc.)
   */
  @Column({ type: "json", nullable: true })
  attributes?: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
