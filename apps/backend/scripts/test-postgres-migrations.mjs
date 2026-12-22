import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import pg from "pg";

test("PostgreSQL migration lock, fresh schema, replay and tenant policies", async () => {
  assert.equal(process.env.PGHOST, "127.0.0.1");
  assert.equal(process.env.PGDATABASE, "genyxo_migration_test");
  assert.ok(process.env.PGPORT && process.env.PGUSER && process.env.PGPASSWORD);
  // Never let a developer's .env override the isolated test connection.
  process.env.DATABASE_URL = "";
  process.env.DB_TYPE = "postgres";
  process.env.PGSSLMODE = "disable";
  process.env.MIGRATION_LOCK_TIMEOUT_SECONDS = "5";
  const { runMigrationsWithLock } = createRequire(import.meta.url)(
    "../dist/database/runner.js",
  );
  const db = new pg.Client();
  await db.connect();
  try {
    const {
      rows: [role],
    } = await db.query(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
    );
    assert.equal(role.rolsuper || role.rolbypassrls, false);
    const tables = await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    );
    assert.equal(tables.rowCount, 0, "Use a fresh, empty test database");

    await db.query(
      "SELECT pg_advisory_lock(hashtext('genyxo_db_migration_lock')::bigint)",
    );
    await assert.rejects(runMigrationsWithLock(), { code: "55P03" });
    await db.query("SELECT pg_advisory_unlock_all()");
    await runMigrationsWithLock();
    const history = () =>
      db.query("SELECT name FROM typeorm_migrations ORDER BY id");
    const initial = await history();
    assert.ok(
      initial.rows.some(({ name }) => name.startsWith("PostgresBaseline")),
    );
    await runMigrationsWithLock();
    assert.deepEqual((await history()).rows, initial.rows);

    await db.query("BEGIN");
    const id = randomUUID();
    await db.query("SELECT set_config('app.current_org_id', $1, true)", [id]);
    await db.query(
      "INSERT INTO organizations (id, name, slug) VALUES ($1, 'Test', 'test')",
      [id],
    );
    const visible = async () =>
      (await db.query("SELECT id FROM organizations")).rowCount;
    assert.equal(await visible(), 1);
    await db.query("SELECT set_config('app.current_org_id', $1, true)", [
      randomUUID(),
    ]);
    assert.equal(await visible(), 0);
    await db.query("ROLLBACK");
    assert.equal(await visible(), 0);
  } finally {
    await db.end();
  }
});
