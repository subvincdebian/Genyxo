import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { User } from "../users/user.entity";
import type { StaffRole } from "./staff-roles";

export type StaffStatus = "active" | "suspended";

@Entity("staff_members")
export class StaffMember {
  @PrimaryGeneratedColumn() id!: number;

  @Index("UQ_staff_members_user", { unique: true })
  @Column({ type: "int" })
  userId!: number;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "userId" })
  user?: User;

  @Column({ type: "varchar", length: 20 }) role!: StaffRole;

  @Column({ type: "varchar", length: 20, default: "active" })
  status!: StaffStatus;

  @Column({ type: "int", nullable: true }) addedBy!: number | null;

  @Column({ type: "int", default: 1 }) accessVersion!: number;

  @Column({ type: "varchar", length: 512, nullable: true, select: false })
  totpSecret!: string | null;

  @Column({ type: Date, nullable: true }) totpConfirmedAt!: Date | null;

  @Column({ type: "int", default: 0, select: false })
  totpLastStep!: number;

  @Column({ type: "json", nullable: true, select: false })
  recoveryCodes!: string[] | null;

  @Column({ type: Date, default: () => "CURRENT_TIMESTAMP" }) createdAt!: Date;

  @Column({ type: Date, nullable: true }) lastSeenAt!: Date | null;
}
