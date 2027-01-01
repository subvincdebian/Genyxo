import { postgresMigrations } from "./database/postgres-migrations";
import { Module } from "@nestjs/common";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { MailerModule } from "@nestjs-modules/mailer";
import { ThrottlerModule, ThrottlerGuard } from "@nestjs/throttler";
import { RedisModule } from "@liaoliaots/nestjs-redis";
import { ThrottlerStorageRedisService } from "./common/throttler-redis.storage";
import { RedisService } from "@liaoliaots/nestjs-redis";

import { AuthModule } from "./auth/auth.module";
import { LimitsModule } from "./common/limits/limits.module";
import { NativeProductModelsModule } from "./chat/native-reconciliation/native-product-models.module";
import { NativePersonalHistoryAppModule } from "./chat/native-reconciliation/native-personal-history-app.module";
import { RealNativeAccountModule } from "./auth/native-desktop/real-native-account.module";
import { UsersModule } from "./users/users.module";
import { NativeAccountProfileModule } from "./profile/native-account-profile.module";
import { NativeWorkspaceModule } from "./chat/native-workspace/native-workspace.module";
import { NativeDisplayNameModule } from "./profile/native-display-name.module";
import { ProfileModule } from "./profile/profile.module";
import { AccountDataModule } from "./account-data/account-data.module";
import { ChatModule } from "./chat/chat.module";
import { PaymentModule } from "./payment/payment.module";
import { BillingModule } from "./billing/billing.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { AdminModule } from "./admin/admin.module";
import { StaffModule } from "./staff/staff.module";
import { SupportModule } from "./support/support.module";
import { EmailModule } from "./email/email.module";
import { AlertsModule } from "./alerts/alerts.module";
import { InvoicesModule } from "./invoices/invoices.module";
import { RedisCacheModule } from "./common/redis-cache.module";
import { HealthModule } from "./health/health.module";
import { MetricsModule } from "./metrics/metrics.module";
import { IdempotencyModule } from "./common/interceptors/idempotency.module";
import { AuditModule } from "./audit/audit.module";
import { ResilienceModule } from "./common/resilience/resilience.module";
import { QueuesModule } from "./queues/queues.module";
import { AnalyticsModule } from "./analytics/analytics.module";
import { OrganizationsModule } from "./organizations/organizations.module";
import { TenantContextInterceptor } from "./organizations/tenant-context.interceptor";
import { EnterpriseAuthModule } from "./enterprise-auth/enterprise-auth.module";
import { ComplianceModule } from "./compliance/compliance.module";
import { TemporalModule } from "./temporal/temporal.module";

// Keep one issuer, and read opt-in settings only after ConfigModule.forRoot
// has run in the imports list. Optional routes do not mint credentials.
function nativeAccountModules() {
  const nativeAccount = RealNativeAccountModule.registerFromApp();
  return [
    NativePersonalHistoryAppModule.forAccount(nativeAccount, process.env),
    NativeProductModelsModule.forAccount(nativeAccount, process.env),
    NativeAccountProfileModule.forAccount(nativeAccount, process.env),
    NativeDisplayNameModule.forAccount(nativeAccount, process.env),
    NativeWorkspaceModule.forAccount(nativeAccount, process.env),
  ];
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TemporalModule,
    RedisModule.forRoot({
      config: process.env.REDIS_URL
        ? {
            url: process.env.REDIS_URL,
            maxRetriesPerRequest: null,
            commandTimeout: 1500,
            connectTimeout: 3000,
            enableReadyCheck: false,
            noDelay: true,
            keepAlive: 10000,
            tls:
              process.env.REDIS_URL.startsWith("rediss://") ||
              process.env.REDIS_TLS === "true" ||
              process.env.REDIS_SSL === "true"
                ? { rejectUnauthorized: true }
                : undefined,
          }
        : {
            host: process.env.REDISHOST || "localhost",
            port: parseInt(process.env.REDISPORT!) || 6379,
            password: process.env.REDISPASSWORD,
            maxRetriesPerRequest: null,
            commandTimeout: 1500,
            connectTimeout: 3000,
            enableReadyCheck: false,
            noDelay: true,
            keepAlive: 10000,
          },
    }),
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redisService: RedisService) => {
        const redisInstance = redisService.getOrThrow();
        return {
          throttlers: [
            {
              ttl: 60000,
              limit: 120,
            },
          ],
          storage: new ThrottlerStorageRedisService(redisInstance),
        };
      },
    }),
    MailerModule.forRoot({
      transport: {
        // SMTP_HOST/SMTP_PORT point local development at a mail catcher.
        host: process.env.SMTP_HOST || "smtp.zoho.eu",
        port: Number(process.env.SMTP_PORT || 587),
        secure: false,
        ...(process.env.VERCEL
          ? {}
          : { pool: true as const, maxConnections: 5, maxMessages: 100 }),
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        ...(process.env.SMTP_HOST
          ? {}
          : {
              auth: {
                user: "info@genyxo.com",
                pass: process.env.ZOHO_APP_PASSWORD,
              },
            }),
      },
      defaults: {
        from: '"Genyxo Support" <info@genyxo.com>',
      },
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const isProduction =
          configService.get<string>("NODE_ENV") === "production" ||
          !!configService.get("VERCEL");

        const databaseUrl = configService.get<string>("DATABASE_URL");
        if (
          configService.get<string>("DB_TYPE") === "postgres" ||
          databaseUrl?.startsWith("postgres")
        ) {
          return {
            type: "postgres",
            installExtensions: false,
            uuidExtension: "pgcrypto",
            url: databaseUrl,
            host: configService.get<string>("PGHOST") || "localhost",
            port: parseInt(configService.get<string>("PGPORT") || "5432", 10),
            username: configService.get<string>("PGUSER") || "postgres",
            password: configService.get<string>("PGPASSWORD") ?? "",
            database: configService.get<string>("PGDATABASE") || "genyxo",
            ssl:
              configService.get<string>("PGSSLMODE") === "require"
                ? {
                    rejectUnauthorized: true,
                    ...(configService.get<string>("PGSSL_CA")
                      ? { ca: configService.get<string>("PGSSL_CA") }
                      : {}),
                  }
                : undefined,
            entities: [__dirname + "/**/*.entity{.ts,.js}"],
            migrations: postgresMigrations,
            migrationsTableName: "typeorm_migrations",
            synchronize: false,
            logging:
              !isProduction && configService.get("DB_LOGGING") === "true",
            retryAttempts: 10,
            retryDelay: 3000,
            autoLoadEntities: true,
          };
        }

        const tidbHost = configService.get<string>("MYSQL_TIDB_HOST");

        const replicaHost = configService.get<string>("MYSQL_REPLICA_HOST");
        const sslEnabled = configService.get<string>("MYSQL_SSL") === "true";
        const sslCa = configService.get<string>("MYSQL_SSL_CA");
        const sslConfig = sslEnabled
          ? {
              rejectUnauthorized: true,
              ...(sslCa ? { ca: sslCa } : {}),
            }
          : undefined;
        const rawPoolLimit = parseInt(
          configService.get<string>("MYSQL_POOL_LIMIT") || "20",
          10,
        );
        const poolLimit = configService.get("VERCEL")
          ? 3
          : Number.isFinite(rawPoolLimit) && rawPoolLimit > 0
            ? rawPoolLimit
            : 20;
        let connectionOptions: any;

        if (tidbHost) {
          connectionOptions = {
            host: tidbHost,
            port:
              parseInt(configService.get<string>("MYSQL_TIDB_PORT")!) || 4000,
            username: configService.get<string>("MYSQL_TIDB_USERNAME"),
            password: configService.get<string>("MYSQL_TIDB_PASSWORD"),
            database:
              configService.get<string>("MYSQL_TIDB_DATABASE") || "test",
            ssl: {
              rejectUnauthorized: true,
              ...(sslCa ? { ca: sslCa } : {}),
            },
          };
        } else if (replicaHost) {
          const masterHost =
            configService.get<string>("MYSQLHOST") || "localhost";
          const masterPort =
            parseInt(configService.get<string>("MYSQLPORT")!) || 3306;
          const masterUser =
            configService.get<string>("MYSQLUSER") ||
            (isProduction ? undefined : "root");
          const masterPassword =
            configService.get<string>("MYSQLPASSWORD") ??
            (isProduction ? undefined : "");
          const database =
            configService.get<string>("MYSQLDATABASE") || "genyxo";

          connectionOptions = {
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
                  port:
                    parseInt(
                      configService.get<string>("MYSQL_REPLICA_PORT") ||
                        String(masterPort),
                      10,
                    ) || masterPort,
                  username:
                    configService.get<string>("MYSQL_REPLICA_USER") ||
                    masterUser,
                  password:
                    configService.get<string>("MYSQL_REPLICA_PASSWORD") ??
                    masterPassword,
                  database,
                  ...(sslConfig ? { ssl: sslConfig } : {}),
                },
              ],
            },
          };
        } else {
          connectionOptions = {
            host: configService.get<string>("MYSQLHOST") || "localhost",
            port: parseInt(configService.get<string>("MYSQLPORT")!) || 3306,
            username:
              configService.get<string>("MYSQLUSER") ||
              (isProduction ? undefined : "root"),
            password:
              configService.get<string>("MYSQLPASSWORD") ??
              (isProduction ? undefined : ""),
            database: configService.get<string>("MYSQLDATABASE"),
            ssl: sslConfig,
          };
        }

        return {
          type: "mysql",
          ...connectionOptions,
          entities: [__dirname + "/**/*.entity{.ts,.js}"],
          migrations: [__dirname + "/database/migrations/*{.ts,.js}"],
          migrationsTableName: "typeorm_migrations",

          // for local
          synchronize:
            !isProduction &&
            configService.get("GENYXO_DB_SYNC") !== "false" &&
            (configService.get<string>("DB_SYNCHRONIZE") === "true" ||
              ["development", "test"].includes(
                configService.get<string>("NODE_ENV") || "",
              )),
          logging: !isProduction && configService.get("DB_LOGGING") === "true",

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
          retryAttempts: 10,
          retryDelay: 3000,
          autoLoadEntities: true,
        };
      },
    }),
    RedisCacheModule,
    LimitsModule,
    AuthModule,
    ...nativeAccountModules(),
    UsersModule,
    ProfileModule,
    AccountDataModule,
    ChatModule,
    PaymentModule,
    BillingModule,
    InvoicesModule,
    NotificationsModule,
    StaffModule,
    AdminModule,
    SupportModule,
    AnalyticsModule,
    EmailModule,
    AlertsModule,
    HealthModule,
    MetricsModule,
    IdempotencyModule,
    AuditModule,
    ResilienceModule,
    OrganizationsModule,
    EnterpriseAuthModule,
    ComplianceModule,
    // A Vercel invocation cannot keep a BullMQ consumer running after response.
    // Optional queue injection in EmailService falls back to awaited SMTP.
    ...(process.env.VERCEL ? [] : [QueuesModule]),
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantContextInterceptor,
    },
  ],
})
export class AppModule {}
