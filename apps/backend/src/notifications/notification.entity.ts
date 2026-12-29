import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  JoinColumn,
  Index,
} from "typeorm";
import { User } from "../users/user.entity";

export enum NotificationType {
  SYSTEM = "SYSTEM",
  SUPPORT = "SUPPORT",
  INFO = "INFO",
}

@Entity("notifications")
@Index(["userId", "isRead"])
@Index(["userId", "createdAt"])
export class Notification {
  @PrimaryGeneratedColumn()
  id!: number;

  @Index()
  @Column()
  userId!: number;

  @ManyToOne(() => User, (user) => user.notifications)
  @JoinColumn({ name: "userId" })
  user?: User;

  @Column()
  title!: string;

  @Column("text")
  message!: string;

  @Column({
    type: "enum",
    enum: NotificationType,
    default: NotificationType.SYSTEM,
  })
  type!: NotificationType;

  @Column({ type: "varchar", length: 512, nullable: true })
  link!: string | null;

  @Column({ type: "varchar", length: 32, nullable: true })
  category!: string | null;

  @Column({ default: false })
  isRead!: boolean;

  @Index("IDX_notifications_created")
  @CreateDateColumn()
  createdAt!: Date;
}
