import { Column, Entity, Index, PrimaryGeneratedColumn } from "typeorm";
import { largeColumn } from "../../database/column-types";

export const DEVICES = ["windows", "mac", "browser", "phone"] as const;
export type DeviceKind = (typeof DEVICES)[number];
export type DraftFile = Readonly<{
  name: string;
  mimeType: string;
  size: number;
}>;

@Entity("chat_handoffs")
@Index("UQ_chat_handoffs_place", ["userId", "kind", "place"], { unique: true })
@Index("IDX_chat_handoffs_updated", ["updatedAt"])
export class ChatHandoff {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  userId!: number;

  @Column({ type: "varchar", length: 10 })
  kind!: "draft" | "open";

  @Column({ type: "varchar", length: 20 })
  place!: string;

  @Column({ type: "int", nullable: true })
  conversationId!: number | null;

  @Column({ type: largeColumn("mediumtext") })
  text!: string;

  @Column({ type: "json" })
  files!: readonly DraftFile[];

  @Column({ type: largeColumn("mediumtext"), nullable: true, select: false })
  fileData!: string | null;

  @Column({ type: "varchar", length: 36 })
  deviceId!: string;

  @Column({ type: "varchar", length: 10 })
  device!: DeviceKind;

  @Column()
  updatedAt!: Date;
}
