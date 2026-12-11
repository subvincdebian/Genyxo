import { MigrationInterface, QueryRunner } from "typeorm";
import { buildPostgresRlsMigrationSql } from "@genyxo/db";

export class EnterpriseMultitenancyAndRls1791936000019 implements MigrationInterface {
  name = "EnterpriseMultitenancyAndRls1791936000019";

  public async up(queryRunner: QueryRunner): Promise<void> {
    const isPostgres = queryRunner.connection.options.type === "postgres";
    const q = isPostgres ? '"' : "`";
    const jsonType = isPostgres ? "jsonb" : "json";
    const tsType = isPostgres ? "timestamptz" : "datetime(6)";
    const defaultNow = isPostgres
      ? "CURRENT_TIMESTAMP"
      : "CURRENT_TIMESTAMP(6)";

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${q}organizations${q} (
        ${q}id${q} varchar(36) PRIMARY KEY,
        ${q}name${q} varchar(160) NOT NULL,
        ${q}slug${q} varchar(100) NOT NULL UNIQUE,
        ${q}domain${q} varchar(255) NULL,
        ${q}domainVerified${q} boolean NOT NULL DEFAULT false,
        ${q}domainVerificationToken${q} varchar(128) NULL,
        ${q}plan${q} varchar(32) NOT NULL DEFAULT 'enterprise',
        ${q}zdrEnabled${q} boolean NOT NULL DEFAULT false,
        ${q}byokKmsKeyArn${q} varchar(512) NULL,
        ${q}ssoEnforced${q} boolean NOT NULL DEFAULT false,
        ${q}siemConfig${q} ${jsonType} NULL,
        ${q}createdAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow},
        ${q}updatedAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${q}org_memberships${q} (
        ${q}id${q} varchar(36) PRIMARY KEY,
        ${q}org_id${q} varchar(36) NOT NULL,
        ${q}user_id${q} int NOT NULL,
        ${q}role${q} varchar(32) NOT NULL DEFAULT 'member',
        ${q}active${q} boolean NOT NULL DEFAULT true,
        ${q}scim_external_id${q} varchar(255) NULL,
        ${q}attributes${q} ${jsonType} NULL,
        ${q}createdAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow},
        ${q}updatedAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow},
        UNIQUE (${q}org_id${q}, ${q}user_id${q})
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${q}workspaces${q} (
        ${q}id${q} varchar(36) PRIMARY KEY,
        ${q}org_id${q} varchar(36) NOT NULL,
        ${q}name${q} varchar(160) NOT NULL,
        ${q}slug${q} varchar(100) NOT NULL,
        ${q}description${q} text NULL,
        ${q}settings${q} ${jsonType} NULL,
        ${q}createdAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow},
        ${q}updatedAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow},
        UNIQUE (${q}org_id${q}, ${q}slug${q})
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${q}api_keys${q} (
        ${q}id${q} varchar(36) PRIMARY KEY,
        ${q}org_id${q} varchar(36) NOT NULL,
        ${q}workspace_id${q} varchar(36) NULL,
        ${q}created_by_user_id${q} int NOT NULL,
        ${q}name${q} varchar(160) NOT NULL,
        ${q}key_prefix${q} varchar(32) NOT NULL,
        ${q}key_hash${q} varchar(64) NOT NULL UNIQUE,
        ${q}scopes${q} ${jsonType} NOT NULL,
        ${q}spend_limit_cents${q} int NULL,
        ${q}spent_cents${q} int NOT NULL DEFAULT 0,
        ${q}rate_limit_rpm${q} int NULL,
        ${q}expires_at${q} ${tsType} NULL,
        ${q}revoked_at${q} ${tsType} NULL,
        ${q}last_used_at${q} ${tsType} NULL,
        ${q}createdAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow},
        ${q}updatedAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${q}sso_connections${q} (
        ${q}id${q} varchar(36) PRIMARY KEY,
        ${q}org_id${q} varchar(36) NOT NULL,
        ${q}provider${q} varchar(32) NOT NULL,
        ${q}enabled${q} boolean NOT NULL DEFAULT true,
        ${q}domain${q} varchar(255) NOT NULL,
        ${q}idp_entity_id${q} varchar(512) NULL,
        ${q}idp_sso_url${q} varchar(1024) NULL,
        ${q}idp_certificate${q} text NULL,
        ${q}oidc_issuer${q} varchar(512) NULL,
        ${q}oidc_client_id${q} varchar(255) NULL,
        ${q}oidc_client_secret_encrypted${q} text NULL,
        ${q}oidc_authorization_url${q} varchar(1024) NULL,
        ${q}oidc_token_url${q} varchar(1024) NULL,
        ${q}workos_connection_id${q} varchar(255) NULL,
        ${q}createdAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow},
        ${q}updatedAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${q}scim_tokens${q} (
        ${q}id${q} varchar(36) PRIMARY KEY,
        ${q}org_id${q} varchar(36) NOT NULL,
        ${q}name${q} varchar(160) NOT NULL,
        ${q}token_hash${q} varchar(64) NOT NULL UNIQUE,
        ${q}active${q} boolean NOT NULL DEFAULT true,
        ${q}last_used_at${q} ${tsType} NULL,
        ${q}createdAt${q} ${tsType} NOT NULL DEFAULT ${defaultNow}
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
    const q = queryRunner.connection.options.type === "postgres" ? '"' : "`";
    await queryRunner.query(`DROP TABLE IF EXISTS ${q}scim_tokens${q}`);
    await queryRunner.query(`DROP TABLE IF EXISTS ${q}sso_connections${q}`);
    await queryRunner.query(`DROP TABLE IF EXISTS ${q}api_keys${q}`);
    await queryRunner.query(`DROP TABLE IF EXISTS ${q}workspaces${q}`);
    await queryRunner.query(`DROP TABLE IF EXISTS ${q}org_memberships${q}`);
    await queryRunner.query(`DROP TABLE IF EXISTS ${q}organizations${q}`);
  }
}
