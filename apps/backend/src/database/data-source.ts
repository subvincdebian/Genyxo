import { postgresMigrations } from "./postgres-migrations";
import * as dotenv from "dotenv";
import * as path from "path";
import { DataSource, DataSourceOptions } from "typeorm";

dotenv.config();

function buildDataSourceOptions(): DataSourceOptions {
  const isProduction =
    process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);

  // 0. Native PostgreSQL mode (enables full PostgreSQL FORCE ROW LEVEL SECURITY)
  if (
    process.env.DB_TYPE === "postgres" ||
    process.env.DATABASE_URL?.startsWith("postgres")
  ) {
    return {
      type: "postgres",
      installExtensions: false,
      uuidExtension: "pgcrypto",
      url: process.env.DATABASE_URL,
      host: process.env.PGHOST || "localhost",
      port: parseInt(process.env.PGPORT || "5432", 10),
      username: process.env.PGUSER || "postgres",
      password: process.env.PGPASSWORD || "",
      database: process.env.PGDATABASE || "genyxo",
      ssl:
        process.env.PGSSLMODE === "require"
          ? {
              rejectUnauthorized: true,
              ...(process.env.PGSSL_CA ? { ca: process.env.PGSSL_CA } : {}),
            }
          : undefined,
      entities: [path.join(__dirname, "../**/*.entity{.ts,.js}")],
      migrations: postgresMigrations,
      migrationsTableName: "typeorm_migrations",
      synchronize: false,
      logging: !isProduction && process.env.DB_LOGGING === "true",
    };
  }

  const tidbHost = process.env.MYSQL_TIDB_HOST;
  const replicaHost = process.env.MYSQL_REPLICA_HOST;
  const sslEnabled = process.env.MYSQL_SSL === "true";
  const sslCa = process.env.MYSQL_SSL_CA;
  const sslConfig = sslEnabled
    ? {
        rejectUnauthorized: true,
        ...(sslCa ? { ca: sslCa } : {}),
      }
    : undefined;
  const rawPoolLimit = parseInt(process.env.MYSQL_POOL_LIMIT || "20", 10);
  const poolLimit = process.env.VERCEL
    ? 3
    : Number.isFinite(rawPoolLimit) && rawPoolLimit > 0
      ? rawPoolLimit
      : 20;

  const baseConfig = {
    entities: [path.join(__dirname, "../**/*.entity{.ts,.js}")],
    migrations: [path.join(__dirname, "./migrations/*{.ts,.js}")],
    migrationsTableName: "typeorm_migrations",
    synchronize: false,
    logging: !isProduction && process.env.DB_LOGGING === "true",
    charset: "utf8mb4",
    timezone: "Z",
    extra: {
      connectionLimit: poolLimit,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
      waitForConnections: true,
      queueLimit: 200,
      connectTimeout: 20000,
      idleTimeout: 60000,
      maxIdle: Math.min(poolLimit, 10),
      decimalNumbers: true,
      maxPreparedStatements: 256,
    },
  };

  // 1. TiDB Cloud Configuration
  if (tidbHost) {
    return {
      type: "mysql",
      ...baseConfig,
      host: tidbHost,
      port: parseInt(process.env.MYSQL_TIDB_PORT || "4000", 10),
      username: process.env.MYSQL_TIDB_USERNAME,
      password: process.env.MYSQL_TIDB_PASSWORD,
      database: process.env.MYSQL_TIDB_DATABASE || "test",
      ssl: {
        rejectUnauthorized: true,
        ...(sslCa ? { ca: sslCa } : {}),
      },
    };
  }

  // 2. Read / Write Replication Split (if replica is configured)
  if (replicaHost) {
    const masterHost = process.env.MYSQLHOST || "localhost";
    const masterPort = parseInt(process.env.MYSQLPORT || "3306", 10);
    const masterUser =
      process.env.MYSQLUSER || (isProduction ? undefined : "root");
    const masterPassword =
      process.env.MYSQLPASSWORD ?? (isProduction ? undefined : "");
    const database = process.env.MYSQLDATABASE || "genyxo";

    return {
      type: "mysql",
      ...baseConfig,
      replication: {
        master: {
          host: masterHost,
          port: masterPort,
          username: masterUser,
          password: masterPassword,
          database,
          ...(sslConfig ? { ssl: sslConfig } : {}),
        },
        slaves: [
          {
            host: replicaHost,
            port: parseInt(
              process.env.MYSQL_REPLICA_PORT || String(masterPort),
              10,
            ),
            username: process.env.MYSQL_REPLICA_USER || masterUser,
            password: process.env.MYSQL_REPLICA_PASSWORD ?? masterPassword,
            database,
            ...(sslConfig ? { ssl: sslConfig } : {}),
          },
        ],
      },
    };
  }

  // 3. Standard Single-Instance MySQL (Local, Railway, Docker)
  return {
    type: "mysql",
    ...baseConfig,
    host: process.env.MYSQLHOST || "localhost",
    port: parseInt(process.env.MYSQLPORT || "3306", 10),
    username: process.env.MYSQLUSER || (isProduction ? undefined : "root"),
    password: process.env.MYSQLPASSWORD ?? (isProduction ? undefined : ""),
    database: process.env.MYSQLDATABASE || "genyxo",
    ssl: sslConfig,
  };
}

export default new DataSource(buildDataSourceOptions());
