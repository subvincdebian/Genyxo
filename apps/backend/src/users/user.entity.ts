import { largeColumn } from "../database/column-types";
import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  BeforeInsert,
  OneToMany,
  JoinColumn,
  ManyToOne,
  Index,
} from "typeorm";
import * as bcrypt from "bcrypt";
import { Role } from "./role.enum";
import type { Message } from "../chat/message.entity";
import type { Conversation } from "../chat/conversation.entity";
import type { Transaction } from "../transactions/transaction.entity";
import type { Notification } from "../notifications/notification.entity";
import type { SupportTicket } from "../support/support.entity";

@Entity("users")
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int", default: 0, select: false })
  sessionVersion!: number;

  @Column({ unique: true, type: "varchar", length: 255 })
  email!: string;

  @Column({ nullable: true, select: false, type: "varchar" })
  password?: string;

  @Index()
  @Column({ nullable: true, type: "varchar", length: 255 })
  name?: string;

  @Column({ type: largeColumn("longtext"), nullable: true })
  avatar?: string;

  @Column({
    type: "enum",
    enum: Role,
    default: Role.USER,
  })
  role!: Role;

  @Column({ default: false })
  isEmailVerified!: boolean;

  @Index()
  @Column({ nullable: true, select: false, type: "varchar", length: 255 })
  verificationToken?: string | null;

  @Column({ type: Date, nullable: true })
  verificationExpires?: Date | null;

  @Index()
  @Column({ type: "varchar", length: 255, nullable: true, select: false })
  resetPasswordToken?: string | null;

  @Column({ type: Date, nullable: true, select: false })
  resetPasswordExpires?: Date | null;

  @Index()
  @Column({ nullable: true, select: false, type: "varchar", length: 255 })
  googleId?: string;

  @Index()
  @Column({ nullable: true, select: false, type: "varchar", length: 255 })
  facebookId?: string;

  @Column({ default: 0, type: "decimal", precision: 10, scale: 2 })
  credits!: number;

  @OneToMany<Transaction>("Transaction", (transaction) => transaction.user)
  transactions?: Transaction[];

  @OneToMany<SupportTicket>("SupportTicket", (ticket) => ticket.user)
  tickets?: SupportTicket[];

  @OneToMany<Message>("Message", (message) => message.user)
  messages?: Message[];

  @Column({ nullable: true })
  requestId?: string;

  @Column({ type: "varchar", default: "text" })
  type?: "text" | "video";

  @OneToMany<Notification>("Notification", (notification) => notification.user)
  notifications?: Notification[];

  @OneToMany<Conversation>("Conversation", (conversation) => conversation.user)
  conversations?: Conversation[];

  @Index()
  @Column({ type: "int", nullable: true })
  referrerId!: number | null;

  @Column({ default: 0, type: "decimal", precision: 10, scale: 2 })
  referralBalance!: number;

  @Column({ unique: true, nullable: true, type: "varchar", length: 20 })
  referralCode!: string;

  @ManyToOne(() => User, (user) => user.referrals)
  @JoinColumn({ name: "referrerId" })
  referrer?: User;

  @OneToMany(() => User, (user) => user.referrer)
  referrals?: User[];

  @Column({ default: false })
  isReferralPaid?: boolean;

  @Index("IDX_users_created")
  @Column({
    type: Date,
    nullable: true,
    select: false,
    default: () => "CURRENT_TIMESTAMP",
  })
  createdAt?: Date | null;

  @Column({ type: Date, nullable: true, select: false })
  blockedAt?: Date | null;

  @BeforeInsert()
  async hashPassword() {
    if (this.password) {
      this.password = await bcrypt.hash(this.password, 12);
    }
  }
}
