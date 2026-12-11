import type { DataSource, QueryRunner } from "typeorm";

/**
 * Tables protected by PostgreSQL Row-Level Security (RLS) scoped to
 * `current_setting('app.current_org_id', true)`.
 */
export const RLS_TENANT_TABLES = [
  "org_memberships",
  "workspaces",
  "api_keys",
  "sso_connections",
  "scim_tokens",
  "audit_logs",
] as const;

export type RlsTenantTable = (typeof RLS_TENANT_TABLES)[number];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertValidOrgId(orgId: string): void {
  if (!orgId || !UUID_REGEX.test(orgId)) {
    throw new Error(`Invalid organization UUID for RLS context: "${orgId}"`);
  }
}

/**
 * Generates PostgreSQL DDL statements that enable and FORCE Row-Level Security
 * on all tenant-scoped tables, plus append-only immutability triggers on `audit_logs`.
 *
 * Because `FORCE ROW LEVEL SECURITY` is enabled, even the table owner / application
 * role cannot read or mutate another organization's rows if a service omits
 * `WHERE org_id = ...`.
 */
export function buildPostgresRlsMigrationSql(): string[] {
  const statements: string[] = [];

  // Organizations table: tenant can only see its own org row
  statements.push(`ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;`);
  statements.push(`ALTER TABLE "organizations" FORCE ROW LEVEL SECURITY;`);
  statements.push(`DROP POLICY IF EXISTS "organizations_tenant_isolation" ON "organizations";`);
  statements.push(
    `CREATE POLICY "organizations_tenant_isolation" ON "organizations"
      USING (id::text = current_setting('app.current_org_id', true))
      WITH CHECK (id::text = current_setting('app.current_org_id', true));`,
  );

  for (const table of RLS_TENANT_TABLES) {
    statements.push(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
    statements.push(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY;`);
    statements.push(`DROP POLICY IF EXISTS "${table}_tenant_isolation" ON "${table}";`);
    statements.push(
      `CREATE POLICY "${table}_tenant_isolation" ON "${table}"
        USING (org_id::text = current_setting('app.current_org_id', true))
        WITH CHECK (org_id::text = current_setting('app.current_org_id', true));`,
    );
  }

  // Append-only enforcement on audit_logs: forbid UPDATE and DELETE at DB level
  statements.push(`
    CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
    RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'audit_logs is append-only: % is forbidden', TG_OP;
    END;
    $$ LANGUAGE plpgsql;
  `);
  statements.push(`DROP TRIGGER IF EXISTS "trg_audit_logs_immutable" ON "audit_logs";`);
  statements.push(`
    CREATE TRIGGER "trg_audit_logs_immutable"
    BEFORE UPDATE OR DELETE ON "audit_logs"
    FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
  `);

  return statements;
}

/**
 * Sets `app.current_org_id` locally for the current transaction on a QueryRunner.
 * Uses `set_config('app.current_org_id', $1, true)` so the setting is strictly
 * transaction-local and never leaks across pooled connections.
 */
export async function setTenantRlsContext(
  queryRunner: QueryRunner,
  orgId: string,
): Promise<void> {
  assertValidOrgId(orgId);
  const driverType = queryRunner.connection.options.type;
  if (driverType === "postgres") {
    await queryRunner.query(
      `SELECT set_config('app.current_org_id', $1, true)`,
      [orgId],
    );
  } else {
    // Fallback session variable for MySQL/TiDB environments
    await queryRunner.query(`SET @app_current_org_id = ?`, [orgId]);
  }
}

/**
 * Executes a unit of work inside a transaction with PostgreSQL RLS
 * (`app.current_org_id`) bound to `orgId`.
 */
export async function withTenantRls<T>(
  dataSource: DataSource,
  orgId: string,
  fn: (queryRunner: QueryRunner) => Promise<T>,
): Promise<T> {
  assertValidOrgId(orgId);
  const queryRunner = dataSource.createQueryRunner();
  await queryRunner.connect();
  await queryRunner.startTransaction();
  try {
    await setTenantRlsContext(queryRunner, orgId);
    const result = await fn(queryRunner);
    await queryRunner.commitTransaction();
    return result;
  } catch (err) {
    await queryRunner.rollbackTransaction();
    throw err;
  } finally {
    await queryRunner.release();
  }
}
