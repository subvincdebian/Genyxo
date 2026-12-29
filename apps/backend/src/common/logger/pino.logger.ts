import pino from "pino";

const isProduction = process.env.NODE_ENV === "production";

const SENSITIVE = [
  "password",
  "newPassword",
  "currentPassword",
  "token",
  "access_token",
  "accessToken",
  "refresh_token",
  "refreshToken",
  "resetPasswordToken",
  "verificationToken",
  "apiKey",
  "secret",
  "clientSecret",
  "authorization",
  "authHeader",
  "cookie",
  "code",
  "email",
  "creditCard",
];

export const pinoConfig: pino.LoggerOptions = {
  level: process.env.LOG_LEVEL || (isProduction ? "info" : "debug"),
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'req.headers["x-webhook-secret"]',
      "req.url",
      'req.headers["x-genyxo-visitor"]',
      'req.headers["x-genyxo-native-ingress"]',
      'res.headers["set-cookie"]',
      ...SENSITIVE.flatMap((name) => [name, `*.${name}`, `*.*.${name}`]),
    ],
    censor: "[REDACTED]",
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level(label) {
      return { level: label };
    },
  },
};
