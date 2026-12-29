import { largeColumn } from "../database/column-types";
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity("chat_library_items")
@Index("IDX_chat_library_user_created", ["userId", "createdAt"])
export class ChatLibraryItem {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  userId!: number;

  @Column({ length: 255 })
  name!: string;

  @Column({ type: "varchar", length: 20 })
  /** "place": a saved map place; content holds {lat, lng, address?, kind?}. */
  type!: "image" | "video" | "audio" | "document" | "place";

  @Column({ type: "text", nullable: true })
  url!: string | null;

  @Column({ type: largeColumn("mediumtext"), nullable: true })
  content!: string | null;

  @Index("IDX_chat_library_source")
  @Column({ type: "int", nullable: true })
  sourceMessageId!: number | null;

  @Column({ default: false })
  isFavorite!: boolean;

  @Index("IDX_chat_library_folder")
  @Column({ type: "int", nullable: true })
  folderId!: number | null;

  /** The chat that generated this media, for "Open source chat". */
  @Index("IDX_chat_library_conversation")
  @Column({ type: "int", nullable: true })
  conversationId!: number | null;

  @Index("IDX_chat_library_items_deleted")
  @DeleteDateColumn({ type: Date, nullable: true })
  deletedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;
}
