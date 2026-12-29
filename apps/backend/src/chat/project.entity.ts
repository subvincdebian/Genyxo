import {
  BeforeInsert,
  BeforeUpdate,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { IAttachedFile } from "./message.entity";

export type ProjectFileInfo = Pick<
  IAttachedFile,
  "id" | "name" | "mime_type" | "size"
>;

export const projectFileList = (
  files: readonly ProjectFileInfo[] | null,
): ProjectFileInfo[] =>
  (files || []).map(({ id, name, mime_type, size }) => ({
    id,
    name,
    mime_type,
    size,
  }));

@Entity("chat_projects")
@Index("IDX_chat_projects_user_updated", ["userId", "updatedAt"])
export class ChatProject {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  userId!: number;

  @Column({ length: 100 })
  name!: string;

  @Column({ type: "text", nullable: true })
  instructions!: string | null;

  /** Sidebar glyph and tint (see project-appearance); null is the plain folder. */
  @Column({ type: "varchar", length: 24, nullable: true })
  icon!: string | null;

  @Column({ type: "varchar", length: 16, nullable: true })
  color!: string | null;

  @Column({ type: "json", nullable: true })
  files!: IAttachedFile[] | null;

  @Column({ type: "json", nullable: true, select: false })
  fileList?: ProjectFileInfo[] | null;

  @Column({ type: Date, nullable: true })
  pinnedAt!: Date | null;

  @Column({ type: "int", nullable: true })
  presetId!: number | null;

  @Index("IDX_chat_projects_deleted")
  @DeleteDateColumn({ type: Date, nullable: true })
  deletedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  @BeforeInsert()
  @BeforeUpdate()
  describeFiles() {
    if (this.files !== undefined) this.fileList = projectFileList(this.files);
  }
}
