import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from "typeorm";
import { largeColumn } from "../database/column-types";

export type SupportAuthor = "user" | "staff";

@Entity("support_messages")
@Index("IDX_support_messages_ticket", ["ticketId", "id"])
export class SupportMessage {
  @PrimaryGeneratedColumn() id!: number;
  @Column({ type: "int" }) ticketId!: number;
  @Index("IDX_support_messages_user")
  @Column({ type: "int" })
  userId!: number;
  @Column({ type: "varchar", length: 10 }) author!: SupportAuthor;
  @Column({ type: "int", nullable: true }) authorId!: number | null;
  @Column({ type: "text" }) body!: string;
  @CreateDateColumn() createdAt!: Date;
}

@Entity("support_files")
@Index("IDX_support_files_ticket", ["ticketId"])
export class SupportFile {
  @PrimaryColumn({ type: "varchar", length: 36 }) id!: string;
  @Column({ type: "int" }) ticketId!: number;
  @Column({ type: "int" }) messageId!: number;
  @Index("IDX_support_files_user")
  @Column({ type: "int" })
  userId!: number;
  @Column({ type: "varchar", length: 200 }) name!: string;
  @Column({ type: "varchar", length: 100 }) mimeType!: string;
  @Column({ type: "int" }) size!: number;
  @Column({ type: largeColumn("longblob"), select: false }) data!: Buffer;
}
