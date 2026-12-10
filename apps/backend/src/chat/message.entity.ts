import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  JoinColumn,
} from "typeorm";
import { Index } from "typeorm";
import { User } from "../users/user.entity";
import { Conversation } from "./conversation.entity";

export interface IAttachedFile {
  id?: string;
  mime_type: string;
  data?: string;
  extracted_text?: string;
  text_chunks?: { index: number; text: string }[];
  name: string;
  size?: number;
}

export interface MessageMeta {
  route?: import("./routing/model-router").RouteDecision;
  factCheck?: import("./fact-check/fact-check.types").FactCheckResult;
  /** Agent mode's plan as it stood when the reply finished. */
  plan?: import("./agent/agent-tools").PlanStep[];
}

@Entity("messages")
@Index(["conversationId", "createdAt"])
export class Message {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "mediumtext" })
  content!: string;

  @Column({ type: "varchar" })
  sender!: "user" | "bot";

  @Column()
  model!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @Index()
  @Column()
  conversationId!: number;

  @ManyToOne(() => Conversation, (conversation) => conversation.messages, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "conversationId" })
  conversation!: Conversation;

  @Index()
  @Column()
  userId!: number;

  @ManyToOne(() => User)
  @JoinColumn({ name: "userId" })
  user!: User;

  @Index()
  @Column({ nullable: true })
  requestId!: string;

  @Column({ type: "varchar", default: "text" })
  type!: "text" | "video";

  // meta + base64
  @Column({ type: "json", nullable: true })
  files!: IAttachedFile[] | null;

  @Column({ type: "json", nullable: true })
  activity!: string[] | null;

  @Column({ type: "json", nullable: true })
  sources!: string[] | null;

  /** Auto-mode route and fact-check results shown with a reply. */
  @Column({ type: "json", nullable: true })
  meta!: MessageMeta | null;

  @Index("IDX_messages_alternative_to")
  @Column({ type: "int", nullable: true })
  alternativeToMessageId!: number | null;
}
