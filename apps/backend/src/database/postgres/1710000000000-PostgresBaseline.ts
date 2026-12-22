import type { MigrationInterface, QueryRunner } from "typeorm";

// Fixed snapshot for new PostgreSQL databases. Keep future changes in new migrations.
export class PostgresBaseline1710000000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE "conversation" (
      "id" SERIAL NOT NULL,
      "publicId" character(36),
      "title" character varying NOT NULL DEFAULT 'New Chat',
      "pinnedAt" TIMESTAMP,
      "archivedAt" TIMESTAMP,
      "lastActivityAt" TIMESTAMP NOT NULL DEFAULT now(),
      "titleSource" character varying(16) NOT NULL DEFAULT 'fallback',
      "titleVersion" integer NOT NULL DEFAULT '0',
      "titleStatus" character varying(16) NOT NULL DEFAULT 'idle',
      "titleAttempts" integer NOT NULL DEFAULT '0',
      "titleLeaseUntil" TIMESTAMP,
      "presetId" integer,
      "contextSummary" text,
      "summaryThroughMessageId" integer NOT NULL DEFAULT '0',
      "projectId" integer,
      "userId" integer NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_864528ec4274360a40f66c29845" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX "IDX_conversation_public_id" ON "conversation" ("publicId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_conversation_project_id" ON "conversation" ("projectId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_c308b1cd542522bb66430fa860" ON "conversation" ("userId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_6d392ae3e9b76d63c726ed954c" ON "conversation" ("userId", "updatedAt") `,
    );
    await runner.query(`CREATE TABLE "messages" (
      "id" SERIAL NOT NULL,
      "content" text NOT NULL,
      "sender" character varying NOT NULL,
      "model" character varying NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "conversationId" integer NOT NULL,
      "userId" integer NOT NULL,
      "requestId" character varying,
      "type" character varying NOT NULL DEFAULT 'text',
      "files" json,
      "activity" json,
      "sources" json,
      "meta" json,
      "alternativeToMessageId" integer,
      CONSTRAINT "PK_18325f38ae6de43878487eff986" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_e5663ce0c730b2de83445e2fd1" ON "messages" ("conversationId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_4838cd4fc48a6ff2d4aa01aa64" ON "messages" ("userId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_1a9a8327f718c21f827d6b12f4" ON "messages" ("requestId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_messages_alternative_to" ON "messages" ("alternativeToMessageId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_751332fc6cc6fc576c6975cd07" ON "messages" ("conversationId", "createdAt") `,
    );
    await runner.query(
      `CREATE TYPE "public"."transactions_status_enum" AS ENUM('PENDING', 'WAITING', 'CONFIRMING', 'APPROVED', 'DECLINED', 'PARTIALLY_PAID')`,
    );
    await runner.query(
      `CREATE TYPE "public"."transactions_type_enum" AS ENUM('PURCHASE', 'SPEND', 'REFUND')`,
    );
    await runner.query(`CREATE TABLE "transactions" (
      "id" SERIAL NOT NULL,
      "packId" integer,
      "externalId" character varying,
      "paymentId" character varying(64),
      "checkedAt" TIMESTAMP,
      "invoiceUrl" character varying(512),
      "amount" numeric(10,2) NOT NULL,
      "creditsAmount" numeric(12,2) NOT NULL, "status" "public"."transactions_status_enum" NOT NULL DEFAULT 'PENDING',
      "provider" character varying NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "userId" integer NOT NULL, "type" "public"."transactions_type_enum" NOT NULL DEFAULT 'PURCHASE',
      "description" character varying,
      CONSTRAINT "PK_a219afd8dd77ed80f5a862f1db9" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_c7677fa092ee0c2659fbf45292" ON "transactions" ("externalId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_transactions_payment" ON "transactions" ("paymentId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_e744417ceb0b530285c08f3865" ON "transactions" ("createdAt") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_b467b9b4b250c7591c883294ca" ON "transactions" ("userId", "createdAt") `,
    );
    await runner.query(
      `CREATE TYPE "public"."notifications_type_enum" AS ENUM('SYSTEM', 'SUPPORT', 'INFO')`,
    );
    await runner.query(`CREATE TABLE "notifications" (
      "id" SERIAL NOT NULL,
      "userId" integer NOT NULL,
      "title" character varying NOT NULL,
      "message" text NOT NULL, "type" "public"."notifications_type_enum" NOT NULL DEFAULT 'SYSTEM',
      "isRead" boolean NOT NULL DEFAULT false,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_692a909ee0fa9383e7859f9b40" ON "notifications" ("userId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_21e65af2f4f242d4c85a92aff4" ON "notifications" ("userId", "createdAt") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_5340fc241f57310d243e5ab20b" ON "notifications" ("userId", "isRead") `,
    );
    await runner.query(
      `CREATE TYPE "public"."support_tickets_status_enum" AS ENUM('OPEN', 'IN_PROGRESS', 'CLOSED')`,
    );
    await runner.query(
      `CREATE TYPE "public"."support_tickets_priority_enum" AS ENUM('LOW', 'MEDIUM', 'HIGH')`,
    );
    await runner.query(`CREATE TABLE "support_tickets" (
      "id" SERIAL NOT NULL,
      "subject" character varying NOT NULL,
      "message" text NOT NULL,
      "adminResponse" text, "status" "public"."support_tickets_status_enum" NOT NULL DEFAULT 'OPEN', "priority" "public"."support_tickets_priority_enum" NOT NULL DEFAULT 'MEDIUM',
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      "userId" integer NOT NULL,
      CONSTRAINT "PK_942e8d8f5df86100471d2324643" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_8679e2ff150ff0e253189ca025" ON "support_tickets" ("userId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_c812ce7c8a017c5a9354d2d8be" ON "support_tickets" ("status", "priority", "createdAt") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_07dbce7cd1515fb301f7d98e8e" ON "support_tickets" ("userId", "createdAt") `,
    );
    await runner.query(
      `CREATE TYPE "public"."users_role_enum" AS ENUM('user', 'admin')`,
    );
    await runner.query(`CREATE TABLE "users" (
      "id" SERIAL NOT NULL,
      "sessionVersion" integer NOT NULL DEFAULT '0',
      "email" character varying(255) NOT NULL,
      "password" character varying,
      "name" character varying(255),
      "avatar" text, "role" "public"."users_role_enum" NOT NULL DEFAULT 'user',
      "isEmailVerified" boolean NOT NULL DEFAULT false,
      "verificationToken" character varying(255),
      "verificationExpires" TIMESTAMP,
      "resetPasswordToken" character varying(255),
      "resetPasswordExpires" TIMESTAMP,
      "googleId" character varying(255),
      "facebookId" character varying(255),
      "credits" numeric(10,2) NOT NULL DEFAULT '0',
      "requestId" character varying,
      "type" character varying NOT NULL DEFAULT 'text',
      "referrerId" integer,
      "referralBalance" numeric(10,2) NOT NULL DEFAULT '0',
      "referralCode" character varying(20),
      "isReferralPaid" boolean NOT NULL DEFAULT false,
      CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"),
      CONSTRAINT "UQ_b7f8278f4e89249bb75c9a15899" UNIQUE ("referralCode"),
      CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_51b8b26ac168fbe7d6f5653e6c" ON "users" ("name") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_945333aaddfc5b9021b2ee94d5" ON "users" ("verificationToken") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_4e8c8c78bc87861c7fb6b44bd3" ON "users" ("resetPasswordToken") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_f382af58ab36057334fb262efd" ON "users" ("googleId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_f9740e1e654a5daddb82c60bd7" ON "users" ("facebookId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_01d209a8373b77bca9e6e2190d" ON "users" ("referrerId") `,
    );
    await runner.query(`CREATE TABLE "auth_sessions" (
      "id" character varying(64) NOT NULL,
      "userId" integer NOT NULL,
      "deviceId" character varying(64),
      "sessionVersion" integer NOT NULL DEFAULT '0',
      "userAgent" character varying(512) NOT NULL DEFAULT '',
      "ip" character varying(64) NOT NULL DEFAULT '',
      "createdAt" TIMESTAMP NOT NULL,
      "lastUsedAt" TIMESTAMP NOT NULL,
      "expiresAt" TIMESTAMP NOT NULL,
      "revokedAt" TIMESTAMP,
      CONSTRAINT "PK_641507381f32580e8479efc36cd" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_auth_history" ON "auth_sessions" ("userId", "createdAt", "id") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_auth_device" ON "auth_sessions" ("userId", "deviceId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_af61a9d20f44e298c7c0a6dbfb" ON "auth_sessions" ("userId", "expiresAt") `,
    );
    await runner.query(
      `CREATE TYPE "public"."payment_events_source_enum" AS ENUM('IPN', 'RECONCILE')`,
    );
    await runner.query(
      `CREATE TYPE "public"."payment_events_outcome_enum" AS ENUM('APPLIED', 'UNCHANGED', 'BAD_SIGNATURE', 'MISMATCH', 'UNKNOWN_ORDER', 'INVALID', 'ERROR')`,
    );
    await runner.query(`CREATE TABLE "payment_events" (
      "id" SERIAL NOT NULL,
      "provider" character varying(20) NOT NULL DEFAULT 'NOWPAYMENTS', "source" "public"."payment_events_source_enum" NOT NULL, "outcome" "public"."payment_events_outcome_enum" NOT NULL,
      "orderId" integer,
      "paymentId" character varying(64),
      "invoiceId" character varying(64),
      "providerStatus" character varying(32),
      "signatureValid" boolean,
      "statusBefore" character varying(20),
      "statusAfter" character varying(20),
      "creditsAdded" integer NOT NULL DEFAULT '0',
      "note" character varying(255),
      "sourceIp" character varying(64),
      "payload" json,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_9f1d16fc78b33e676940a32e8b5" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_payment_events_payment" ON "payment_events" ("paymentId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_payment_events_created" ON "payment_events" ("createdAt") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_payment_events_order_created" ON "payment_events" ("orderId", "createdAt") `,
    );
    await runner.query(`CREATE TABLE "integration_connections" (
      "id" SERIAL NOT NULL,
      "userId" integer NOT NULL,
      "pluginId" character varying(40) NOT NULL,
      "accountLabel" character varying(200),
      "scopes" json,
      "encryptedAccessToken" text NOT NULL,
      "encryptedRefreshToken" text,
      "expiresAt" TIMESTAMP,
      "metadata" json,
      "status" character varying(16) NOT NULL DEFAULT 'connected',
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_b1ec518bfa5fa7404045412de2e" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX "UQ_integration_owner_plugin" ON "integration_connections" ("userId", "pluginId") `,
    );
    await runner.query(`CREATE TABLE "invoices" (
      "id" SERIAL NOT NULL,
      "number" character varying(32) NOT NULL,
      "series" character varying(20) NOT NULL,
      "sequence" integer NOT NULL,
      "transactionId" integer NOT NULL,
      "userId" integer NOT NULL,
      "issuedAt" TIMESTAMP NOT NULL,
      "orderedAt" TIMESTAMP NOT NULL,
      "paidAt" TIMESTAMP,
      "currency" character(3) NOT NULL DEFAULT 'USD',
      "description" character varying(120) NOT NULL,
      "credits" integer NOT NULL,
      "subtotal" numeric(10,2) NOT NULL,
      "tax" numeric(10,2) NOT NULL,
      "total" numeric(10,2) NOT NULL,
      "paymentMethod" character varying(40) NOT NULL,
      "seller" text NOT NULL,
      "buyer" text NOT NULL,
      "taxNote" character varying(300),
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_668cef7c22a427fd822cc1be3ce" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX "UQ_invoices_number" ON "invoices" ("number") `,
    );
    await runner.query(
      `CREATE UNIQUE INDEX "UQ_invoices_transaction" ON "invoices" ("transactionId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_invoices_user" ON "invoices" ("userId") `,
    );
    await runner.query(
      `CREATE UNIQUE INDEX "UQ_invoices_series_sequence" ON "invoices" ("series", "sequence") `,
    );
    await runner.query(`CREATE TABLE "invoice_sequences" (
      "series" character varying(20) NOT NULL,
      "lastNumber" integer NOT NULL DEFAULT '0',
      CONSTRAINT "PK_73389b511cde7c178d73fc2eb99" PRIMARY KEY ("series")
    )`);
    await runner.query(`CREATE TABLE "integration_clients" (
      "id" SERIAL NOT NULL,
      "issuer" character varying(255) NOT NULL,
      "redirectUri" character varying(255) NOT NULL,
      "clientId" character varying(2048) NOT NULL,
      "encryptedClientSecret" text,
      "authMethod" character varying(40) NOT NULL DEFAULT 'none',
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_38a6ed3834fe9aeb1d467c4804f" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX "UQ_integration_client" ON "integration_clients" ("issuer", "redirectUri") `,
    );
    await runner.query(`CREATE TABLE "chat_projects" (
      "id" SERIAL NOT NULL,
      "userId" integer NOT NULL,
      "name" character varying(100) NOT NULL,
      "instructions" text,
      "icon" character varying(24),
      "color" character varying(16),
      "files" json,
      "pinnedAt" TIMESTAMP,
      "presetId" integer,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_774fd0441b6253fb7cee0a8e359" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_chat_projects_user_updated" ON "chat_projects" ("userId", "updatedAt") `,
    );
    await runner.query(`CREATE TABLE "integration_actions" (
      "id" character varying(36) NOT NULL,
      "userId" integer NOT NULL,
      "conversationId" integer,
      "messageId" integer,
      "pluginId" character varying(40) NOT NULL,
      "tool" character varying(64) NOT NULL,
      "args" json NOT NULL,
      "preview" json NOT NULL,
      "status" character varying(16) NOT NULL DEFAULT 'pending',
      "result" json,
      "expiresAt" TIMESTAMP NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_eb713cf3637af01a15505e68128" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_integration_action_owner" ON "integration_actions" ("userId", "createdAt") `,
    );
    await runner.query(`CREATE TABLE "chat_library_items" (
      "id" SERIAL NOT NULL,
      "userId" integer NOT NULL,
      "name" character varying(255) NOT NULL,
      "type" character varying(20) NOT NULL,
      "url" text,
      "content" text,
      "sourceMessageId" integer,
      "isFavorite" boolean NOT NULL DEFAULT false,
      "folderId" integer,
      "conversationId" integer,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_c64f1207dabec832004d637f819" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_chat_library_user_created" ON "chat_library_items" ("userId", "createdAt") `,
    );
    await runner.query(`CREATE TABLE "billing_profiles" (
      "userId" integer NOT NULL,
      "payload" text,
      "stripeCustomerId" character varying(64),
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_d3813dfe44778a5e715720a987d" PRIMARY KEY ("userId")
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX "IDX_billing_stripe_customer" ON "billing_profiles" ("stripeCustomerId") `,
    );
    await runner.query(`CREATE TABLE "funnel_daily" (
      "id" SERIAL NOT NULL,
      "day" date NOT NULL,
      "event" character varying(40) NOT NULL,
      "label" character varying(40) NOT NULL DEFAULT '',
      "count" integer NOT NULL DEFAULT '0',
      CONSTRAINT "PK_a31daa6334b969cd037eb49360b" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX "UQ_funnel_daily_day_event_label" ON "funnel_daily" ("day", "event", "label") `,
    );
    await runner.query(`CREATE TABLE "generated_media" (
      "id" character varying(36) NOT NULL,
      "userId" integer NOT NULL,
      "conversationId" integer,
      "kind" character varying(12) NOT NULL,
      "status" character varying(12) NOT NULL DEFAULT 'pending',
      "mimeType" character varying(80),
      "prompt" text NOT NULL,
      "provider" character varying(80) NOT NULL,
      "jobId" character varying(120),
      "data" bytea,
      "cost" integer NOT NULL DEFAULT '0',
      "fileName" character varying(200),
      "error" character varying(300),
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_ff88a0b49d3b1a345120a3a99dc" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_generated_media_owner" ON "generated_media" ("userId", "createdAt") `,
    );
    await runner.query(`CREATE TABLE "knowledge_sources" (
      "id" SERIAL NOT NULL,
      "userId" integer NOT NULL,
      "projectId" integer NOT NULL,
      "kind" character varying(16) NOT NULL,
      "title" character varying(255) NOT NULL,
      "url" character varying(2048),
      "externalId" character varying(255),
      "mimeType" character varying(120),
      "size" integer NOT NULL DEFAULT '0',
      "status" character varying(16) NOT NULL DEFAULT 'ready',
      "error" character varying(500),
      "pages" integer NOT NULL DEFAULT '0',
      "chunks" integer NOT NULL DEFAULT '0',
      "characters" integer NOT NULL DEFAULT '0',
      "syncedAt" TIMESTAMP,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_d92b58df209366bc2a9cc542581" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_knowledge_sources_project" ON "knowledge_sources" ("userId", "projectId") `,
    );
    await runner.query(`CREATE TABLE "knowledge_chunks" (
      "id" SERIAL NOT NULL,
      "sourceId" integer NOT NULL,
      "userId" integer NOT NULL,
      "projectId" integer NOT NULL,
      "ordinal" integer NOT NULL,
      "page" integer,
      "heading" character varying(255),
      "text" text NOT NULL,
      CONSTRAINT "PK_81af684d79d321813c41019a5cd" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "FTX_knowledge_chunks_text" ON "knowledge_chunks" ("text") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_knowledge_chunks_project" ON "knowledge_chunks" ("userId", "projectId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_knowledge_chunks_source" ON "knowledge_chunks" ("sourceId", "ordinal") `,
    );
    await runner.query(`CREATE TABLE "chat_workspace_records" (
      "id" SERIAL NOT NULL,
      "userId" integer NOT NULL,
      "kind" character varying(24) NOT NULL,
      "recordKey" character varying(64) NOT NULL,
      "data" json NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_c127f3966793c4bc7b8e39c60af" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE UNIQUE INDEX "UQ_workspace_owner_key" ON "chat_workspace_records" ("userId", "kind", "recordKey") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_workspace_owner_kind" ON "chat_workspace_records" ("userId", "kind") `,
    );
    await runner.query(`CREATE TABLE "audit_logs" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "org_id" character varying(36),
      "sequence_number" bigint,
      "prev_hash" character varying(64),
      "entry_hash" character varying(64),
      "actorId" integer,
      "userId" integer,
      "action" character varying(100) NOT NULL,
      "resource" character varying(100) NOT NULL,
      "resourceId" character varying(255),
      "oldValues" json,
      "newValues" json,
      "ipAddress" character varying(64),
      "userAgent" character varying(512),
      "status" character varying(32) NOT NULL DEFAULT 'SUCCESS',
      "errorMessage" text,
      "metadata" json,
      "createdAt" TIMESTAMP(6) NOT NULL DEFAULT now(),
      CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY ("id")
    )`);
    await runner.query(
      `CREATE INDEX "IDX_8f3655b4b607ce3e7a3fb90678" ON "audit_logs" ("org_id") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_2dc33f7f3c22e2e7badafca1d1" ON "audit_logs" ("actorId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_cfa83f61e4d27a87fcae1e025a" ON "audit_logs" ("userId") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_cee5459245f652b75eb2759b4c" ON "audit_logs" ("action") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_c69efb19bf127c97e6740ad530" ON "audit_logs" ("createdAt") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_0ec936941eb8556fcd7a1f0eae" ON "audit_logs" ("action", "createdAt") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_99e589da8f9e9326ee0d01a028" ON "audit_logs" ("userId", "createdAt") `,
    );
    await runner.query(
      `CREATE INDEX "IDX_678217ebecd415a0db47435d15" ON "audit_logs" ("actorId", "createdAt") `,
    );
    await runner.query(
      `ALTER TABLE "conversation" ADD CONSTRAINT "FK_c308b1cd542522bb66430fa860a" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "messages" ADD CONSTRAINT "FK_e5663ce0c730b2de83445e2fd19" FOREIGN KEY ("conversationId") REFERENCES "conversation"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "messages" ADD CONSTRAINT "FK_4838cd4fc48a6ff2d4aa01aa646" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "transactions" ADD CONSTRAINT "FK_6bb58f2b6e30cb51a6504599f41" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "notifications" ADD CONSTRAINT "FK_692a909ee0fa9383e7859f9b406" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "support_tickets" ADD CONSTRAINT "FK_8679e2ff150ff0e253189ca0253" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_01d209a8373b77bca9e6e2190d0" FOREIGN KEY ("referrerId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "auth_sessions" ADD CONSTRAINT "FK_925b24d7fc2f9324ce972aee025" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "billing_profiles" ADD CONSTRAINT "FK_d3813dfe44778a5e715720a987d" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "knowledge_sources" ADD CONSTRAINT "FK_334aaed307b138f3b0c1cc6c506" FOREIGN KEY ("projectId") REFERENCES "chat_projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await runner.query(
      `ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "FK_041089e31a9e0cc3a4c6ed17cb0" FOREIGN KEY ("sourceId") REFERENCES "knowledge_sources"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  down(): Promise<void> {
    throw new Error(
      "Restore a verified backup to roll back the PostgreSQL baseline.",
    );
  }
}
