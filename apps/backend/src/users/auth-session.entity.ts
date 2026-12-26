import {
  Entity,
  PrimaryColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
} from "typeorm";
import { User } from "./user.entity";
@Entity("auth_sessions")
@Index(["userId", "expiresAt"])
@Index("IDX_auth_device", ["userId", "deviceId"])
@Index("IDX_auth_history", ["userId", "createdAt", "id"])
export class AuthSession {
  @PrimaryColumn({ type: "varchar", length: 64 }) id!: string;
  @Column() userId!: number;
  @Column({ type: "varchar", length: 64, nullable: true }) deviceId!:
    string | null;
  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "userId" })
  user!: User;
  @Column({ default: 0 }) sessionVersion!: number;
  @Column({ type: "varchar", length: 512, default: "" }) userAgent!: string;
  @Column({ type: "varchar", length: 64, default: "" }) ip!: string;
  @Column({ type: Date }) createdAt!: Date;
  @Column({ type: Date }) lastUsedAt!: Date;
  @Column({ type: Date }) expiresAt!: Date;
  @Column({ type: Date, nullable: true }) revokedAt!: Date | null;
}
