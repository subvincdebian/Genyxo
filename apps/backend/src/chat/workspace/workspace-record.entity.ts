import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

export type WorkspaceKind =
  | "memory"
  | "preset"
  | "preset-selection"
  | "folder"
  | "library-hidden"
  | "connection"
  | "preferences"
  | "request"
  | "scheduled-run"
  | "task"
  | "share"
  | "project-state"
  | "chat-state"
  | "pin"
  | "device-name"
  | "account-deletion"
  | "account-export"
  | "skill"
  | "skill-files"
  | "own-key"
  | "own-models"
  | "task-trash"
  | "memory-trash"
  | "project-trash";

@Entity("chat_workspace_records")
@Index("IDX_workspace_owner_kind", ["userId", "kind"])
@Index("UQ_workspace_owner_key", ["userId", "kind", "recordKey"], {
  unique: true,
})
export class WorkspaceRecord {
  @PrimaryGeneratedColumn() id!: number;
  @Column() userId!: number;
  @Column({ type: "varchar", length: 24 }) kind!: WorkspaceKind;
  @Column({ length: 64 }) recordKey!: string;
  @Column({ type: "json" }) data!: Record<string, any>;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
