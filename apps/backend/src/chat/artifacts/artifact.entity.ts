import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { largeColumn } from "../../database/column-types";
import type { ArtifactAuthor, ArtifactKind } from "./artifact-kinds";

@Entity("chat_artifacts")
@Index("IDX_chat_artifacts_user", ["userId"])
@Index("IDX_chat_artifacts_conversation", ["conversationId"])
export class ChatArtifact {
  @PrimaryColumn({ type: "varchar", length: 36 })
  id!: string;

  @Column({ type: "int" })
  userId!: number;

  @Column({ type: "varchar", length: 20 })
  kind!: ArtifactKind;

  @Column({ type: "varchar", length: 200 })
  title!: string;

  @Column({ type: largeColumn("mediumtext") })
  content!: string;

  @Column({ type: "int", default: 1 })
  revision!: number;

  @Column({ type: "varchar", length: 10 })
  author!: ArtifactAuthor;

  @Column({ type: "int", nullable: true })
  conversationId!: number | null;

  @Index("IDX_chat_artifacts_deleted")
  @DeleteDateColumn({ type: Date, nullable: true })
  deletedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}

@Entity("chat_artifact_versions")
@Index("UQ_chat_artifact_versions", ["artifactId", "revision"], {
  unique: true,
})
@Index("IDX_chat_artifact_versions_user", ["userId"])
export class ChatArtifactVersion {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "varchar", length: 36 })
  artifactId!: string;

  @Column({ type: "int" })
  userId!: number;

  @Column({ type: "int" })
  revision!: number;

  @Column({ type: "varchar", length: 200 })
  title!: string;

  @Column({ type: largeColumn("mediumtext") })
  content!: string;

  @Column({ type: "varchar", length: 10 })
  author!: ArtifactAuthor;

  @CreateDateColumn()
  createdAt!: Date;
}
