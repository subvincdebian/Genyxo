import "./tracer";
// Explicit top-level imports so Vercel's NestJS runtime tracer includes all
// runtime dependencies in the serverless bundle.
import "reflect-metadata";
import "rxjs";
import "@fastify/middie";
import "ioredis";
import "@nestjs/typeorm";
import "typeorm";
import "mysql2";
import "@nestjs/passport";
import "@nestjs/jwt";
import "@nestjs/config";
import "@nestjs/throttler";
import "@nestjs/bullmq";
import "@nestjs/axios";
import "@nestjs/swagger";
import "@nestjs/websockets";
import "@nestjs/platform-socket.io";
import "@nestjs-modules/mailer";
import "@socket.io/redis-adapter";
import "@anthropic-ai/sdk";
import "@fal-ai/client";
import "@google/generative-ai";
import "@temporalio/client";
import "axios";
import "bcrypt";
import "bullmq";
import "class-transformer";
import "class-validator";
import "cookie-parser";
import "dotenv";
import "fast-json-stringify";
import "fastify";
import "graphql";
import "handlebars";
import "nodemailer";
import "openai";
import "opossum";
import "passport";
import "passport-facebook";
import "passport-google-oauth20";
import "passport-jwt";
import "pdf-parse";
import "pdfkit";
import "pino";
import "prom-client";
import "stripe";
process.env.UV_THREADPOOL_SIZE = process.env.UV_THREADPOOL_SIZE || "64";

import * as dns from "dns";
dns.setDefaultResultOrder("ipv4first");

import { NestFactory } from "@nestjs/core";
import {
  ValidationPipe,
  Logger,
  VersioningType,
  VERSION_NEUTRAL,
} from "@nestjs/common";
import {
  FastifyAdapter,
  NestFastifyApplication,
} from "@nestjs/platform-fastify";
import fastifyHelmet from "@fastify/helmet";
import fastifyCompress from "@fastify/compress";
import { randomUUID } from "crypto";
import * as zlib from "zlib";
import * as Sentry from "@sentry/node";
import { setupSwagger } from "./swagger.config";
import { AppModule } from "./app.module";
import { pinoConfig } from "./common/logger/pino.logger";
import { MetricsInterceptor } from "./metrics/metrics.interceptor";
import { Rfc7807ExceptionFilter } from "./common/filters/rfc7807-exception.filter";
import { RedisService } from "@liaoliaots/nestjs-redis";
import { useVisitorIp } from "./common/visitor-ip";
import { RedisIoAdapter } from "./common/redis-io.adapter";

function createFastifyAdapter(): FastifyAdapter {
  return new FastifyAdapter({
    logger: process.env.NODE_ENV === "production" ? pinoConfig : true,
    requestIdHeader: false,
    genReqId: (request) => {
      const given = request.headers["x-request-id"];
      return typeof given === "string" && /^[\w-]{8,64}$/.test(given)
        ? given
        : randomUUID();
    },
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: (_address: string, hop: number) =>
      hop <= (Number(process.env.TRUST_PROXY_HOPS) || 1),
    keepAliveTimeout: 65000,
    forceCloseConnections: true,
    routerOptions: {
      ignoreTrailingSlash: true,
    },
  });
}

async function configureApp(app: NestFastifyApplication) {
  app.enableShutdownHooks();

  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: [VERSION_NEUTRAL, "1"],
  });

  if (process.env.SENTRY_DSN) {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.NODE_ENV || "development",
      tracesSampleRate: 0.1,
    });
  }

  app.useGlobalFilters(new Rfc7807ExceptionFilter());

  setupSwagger(app);

  const metricsInterceptor = app.get(MetricsInterceptor);
  app.useGlobalInterceptors(metricsInterceptor);

  const httpServer = app.getHttpServer();
  if (httpServer) {
    httpServer.headersTimeout = 66000;
    httpServer.keepAliveTimeout = 65000;
    httpServer.requestTimeout = 65000;
    httpServer.on("connection", (socket: any) => {
      socket.setNoDelay(true);
    });
  }

  app
    .getHttpAdapter()
    .getInstance()
    .addHook("onRequest", (request, _reply, done) => {
      useVisitorIp(request);
      done();
    });

  await app.register(fastifyHelmet as any, {
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    },
    noSniff: true,
    originAgentCluster: true,
    dnsPrefetchControl: { allow: false },
    permittedCrossDomainPolicies: { permittedPolicies: "none" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    xssFilter: true,
    frameguard: { action: "deny" },
  });

  await app.register(fastifyCompress as any, {
    encodings: ["brotli", "gzip"],
    threshold: 1024,
    brotliOptions: {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
      },
    },
    zlibOptions: {
      level: 6,
    },
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      stopAtFirstError: true,
    }),
  );

  const isProd = process.env.NODE_ENV === "production";
  const rawOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",")
        .map((o) => o.trim())
        .filter((o) => o && o !== "*")
    : isProd
      ? ["https://genyxo.com", "https://www.genyxo.com"]
      : [
          "https://genyxo.com",
          "http://localhost:3000",
          "http://localhost:3001",
        ];

  const allowedOrigins = isProd
    ? rawOrigins.filter(
        (o) => !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o),
      )
    : rawOrigins;

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE"],
    allowedHeaders: [
      "Content-Type",
      "Accept",
      "Authorization",
      "Idempotency-Key",
      "X-Request-Id",
    ],
    maxAge: 86400,
  });
}

// A stray rejected promise (a provider SDK failing in the background) must
// cost one request, not the whole server for every user.
const bootstrapLogger = new Logger("Bootstrap");

process.on("unhandledRejection", (reason) => {
  bootstrapLogger.error(
    "Unhandled promise rejection",
    reason instanceof Error ? reason.stack || reason.message : String(reason),
  );
});

async function bootstrap() {
  const adapter = createFastifyAdapter();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    adapter,
  );

  await configureApp(app);

  const socketAdapter = new RedisIoAdapter(
    app,
    app.get(RedisService).getOrThrow(),
  );
  try {
    await socketAdapter.connect();
  } catch (error) {
    await app.close();
    throw error;
  }
  app.useWebSocketAdapter(socketAdapter);

  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  await app.listen(port, "0.0.0.0");
  Logger.log(`Application is running on: ${await app.getUrl()}`, "Bootstrap");
}

// Vercel's native NestJS runtime captures this HTTP server, including upgrades.
if (!process.env.OPENAPI_GENERATE) {
  void bootstrap();
}
