import { MigrationInterface, QueryRunner } from "typeorm";
import { buildPostgresRlsMigrationSql } from "@genyxo/db";

export class EnterpriseMultitenancyAndRls1791936000019 implements MigrationInterface {
  name = "EnterpriseMultitenancyAndRls1791936000019";

  public async up(queryRunner: QueryRunner): Promise<void> {
    const isPostgres = queryRunner.connection.options.type === "postgres";
    const jsonType = isPostgres ? "jsonb" : "json";
    const tsType = isPostgres ? "timestamptz" : "datetime(6)";

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "organizations" (
        "id" varchar(36) PRIMARY KEY,
        "name" varchar(160) NOT NULL,
        "slug" varchar(100) NOT NULL UNIQUE,
        "domain" varchar(255) NULL,
        "domainVerified" boolean NOT NULL DEFAULT false,
        "domainVerificationToken" varchar(128) NULL,
        "plan" varchar(32) NOT NULL DEFAULT 'enterprise',
        "zdrEnabled" boolean NOT NULL DEFAULT false,
        "byokKmsKeyArn" varchar(512) NULL,
        "ssoEnforced" boolean NOT NULL DEFAULT false,
        "siemConfig" ${jsonType} NULL,
        "createdAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "org_memberships" (
        "id" varchar(36) PRIMARY KEY,
        "org_id" varchar(36) NOT NULL,
        "user_id" int NOT NULL,
        "role" varchar(32) NOT NULL DEFAULT 'member',
        "active" boolean NOT NULL DEFAULT true,
        "scim_external_id" varchar(255) NULL,
        "attributes" ${jsonType} NULL,
        "createdAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE ("org_id", "user_id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "workspaces" (
        "id" varchar(36) PRIMARY KEY,
        "org_id" varchar(36) NOT NULL,
        "name" varchar(160) NOT NULL,
        "slug" varchar(100) NOT NULL,
        "description" text NULL,
        "settings" ${jsonType} NULL,
        "createdAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE ("org_id", "slug")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "api_keys" (
        "id" varchar(36) PRIMARY KEY,
        "org_id" varchar(36) NOT NULL,
        "workspace_id" varchar(36) NULL,
        "created_by_user_id" int NOT NULL,
        "name" varchar(160) NOT NULL,
        "key_prefix" varchar(32) NOT NULL,
        "key_hash" varchar(64) NOT NULL UNIQUE,
        "scopes" ${jsonType} NOT NULL,
        "spend_limit_cents" int NULL,
        "spent_cents" int NOT NULL DEFAULT 0,
        "rate_limit_rpm" int NULL,
        "expires_at" ${tsType} NULL,
        "revoked_at" ${tsType} NULL,
        "last_used_at" ${tsType} NULL,
        "createdAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sso_connections" (
        "id" varchar(36) PRIMARY KEY,
        "org_id" varchar(36) NOT NULL,
        "provider" varchar(32) NOT NULL,
        "enabled" boolean NOT NULL DEFAULT true,
        "domain" varchar(255) NOT NULL,
        "idp_entity_id" varchar(512) NULL,
        "idp_sso_url" varchar(1024) NULL,
        "idp_certificate" text NULL,
        "oidc_issuer" varchar(512) NULL,
        "oidc_client_id" varchar(255) NULL,
        "oidc_client_secret_encrypted" text NULL,
        "oidc_authorization_url" varchar(1024) NULL,
        "oidc_token_url" varchar(1024) NULL,
        "workos_connection_id" varchar(255) NULL,
        "createdAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "scim_tokens" (
        "id" varchar(36) PRIMARY KEY,
        "org_id" varchar(36) NOT NULL,
        "name" varchar(160) NOT NULL,
        "token_hash" varchar(64) NOT NULL UNIQUE,
        "active" boolean NOT NULL DEFAULT true,
        "last_used_at" ${tsType} NULL,
        "createdAt" ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Add hash-chain & tenant columns to audit_logs
    if (isPostgres) {
      await queryRunner.query(
        `ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "org_id" varchar(36) NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "sequence_number" bigint NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "prev_hash" varchar(64) NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "entry_hash" varchar(64) NULL`,
      );

      for (const stmt of buildPostgresRlsMigrationSql()) {
        await queryRunner.query(stmt);
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "scim_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "sso_connections"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "api_keys"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "workspaces"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "org_memberships"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "organizations"`);
  }
}
