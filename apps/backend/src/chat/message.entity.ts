import { largeColumn } from "../database/column-types";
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
  note?: string;
}

export interface MessageMeta {
  route?: import("./routing/model-router").RouteDecision;
  factCheck?: import("./fact-check/fact-check.types").FactCheckResult;
  /** Agent mode's plan as it stood when the reply finished. */
  plan?: import("./agent/agent-tools").PlanStep[];
  /** How the model reached the answer: timed steps and its own reasoning summary. */
  reasoning?: MessageReasoning;
  context?: import("./context/context-budget").ContextUsage;
  /** The answer rewritten in plain language (Reading mode), made once on request. */
  simplified?: { markdown: string; model: string; at: string };
  /** What the user will likely send next, offered in the composer (1–3). */
  next?: string[];
  rating?: "like" | "dislike";
  /** Earlier versions of the answer, newest last, from in-place rewrites (for Undo). */
  revisions?: { content: string; instruction: string; at: string }[];
}

export interface MessageReasoning {
  /** Steps in order, each with milliseconds since the turn started. */
  steps: { title: string; ms: number }[];
  /** The model's own summary of its thinking, when the provider shares one. */
  thoughts?: string;
  /** Milliseconds until the first word of the answer. */
  firstTokenMs?: number;
  totalMs: number;
}

@Entity("messages")
@Index(["conversationId", "createdAt"])
@Index("FTX_messages_content", ["content"], { fulltext: true })
export class Message {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: largeColumn("mediumtext") })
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
