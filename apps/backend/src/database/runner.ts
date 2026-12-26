import { Logger } from "@nestjs/common";
import type { QueryRunner } from "typeorm";
import dataSource from "./data-source";

const logger = new Logger("MigrationRunner");

const LOCK_NAME = "genyxo_db_migration_lock";
const RAW_LOCK_TIMEOUT = parseInt(
  process.env.MIGRATION_LOCK_TIMEOUT_SECONDS || "60",
  10,
);
const LOCK_TIMEOUT_SECONDS = Number.isFinite(RAW_LOCK_TIMEOUT)
  ? Math.max(5, Math.min(RAW_LOCK_TIMEOUT, 600))
  : 60;

function hasMigrationLock(result: unknown): boolean {
  const row: unknown = Array.isArray(result) ? result[0] : undefined;
  return (
    typeof row === "object" &&
    row !== null &&
    "locked" in row &&
    (row.locked === 1 || row.locked === "1")
  );
}

export async function runMigrationsWithLock(): Promise<void> {
  let lockRunner: QueryRunner | undefined;
  let hasLock = false;
  const postgres = dataSource.options.type === "postgres";
  try {
    logger.log("Initializing database connection...");
    await dataSource.initialize();
    // Session advisory locks belong to a connection, not to the connection pool.
    lockRunner = dataSource.createQueryRunner("master");
    await lockRunner.connect();
    if (postgres) {
      // The dedicated connection is destroyed at the end of this run.
      await lockRunner.query("SELECT set_config('lock_timeout', $1, false)", [
        `${LOCK_TIMEOUT_SECONDS}s`,
      ]);
      await lockRunner.query("SELECT pg_advisory_lock(hashtext($1)::bigint)", [
        LOCK_NAME,
      ]);
    } else {
      const result: unknown = await lockRunner.query(
        "SELECT GET_LOCK(?, ?) AS locked",
        [LOCK_NAME, LOCK_TIMEOUT_SECONDS],
      );
      if (!hasMigrationLock(result)) {
        throw new Error(
          `Timed out waiting ${LOCK_TIMEOUT_SECONDS}s for the migration lock.`,
        );
      }
    }
    hasLock = true;
    const executed = await dataSource.runMigrations({ transaction: "each" });
    logger.log(`Completed ${executed.length} migration(s).`);
  } finally {
    // Always release the same connection, including failed migrations and timeouts.
    try {
      if (hasLock && lockRunner) {
        await lockRunner
          .query(
            postgres
              ? "SELECT pg_advisory_unlock(hashtext($1)::bigint)"
              : "SELECT RELEASE_LOCK(?)",
            [LOCK_NAME],
          )
          .catch(() => undefined);
      }
    } finally {
      try {
        await lockRunner?.release().catch(() => undefined);
      } finally {
        if (dataSource.isInitialized) {
          await dataSource.destroy().catch(() => undefined);
        }
      }
    }
  }
}

export async function runMigrationCli(): Promise<void> {
  try {
    await runMigrationsWithLock();
  } catch {
    // Database errors may contain SQL or credentials; keep deployment logs safe.
    logger.error(
      "Migration failed. Check database access, lock contention and pending migrations.",
    );
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void runMigrationCli();
}
