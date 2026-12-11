import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from "typeorm";

@Entity("scim_tokens")
export class ScimToken {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Index()
  @Column({ name: "org_id", type: "uuid" })
  orgId!: string;

  @Column({ type: "varchar", length: 160 })
  name!: string;

  @Column({ name: "token_hash", type: "varchar", length: 64, unique: true })
  tokenHash!: string;

  @Column({ type: "boolean", default: true })
  active!: boolean;

  @Column({ name: "last_used_at", type: "datetime", nullable: true })
  lastUsedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;
}
