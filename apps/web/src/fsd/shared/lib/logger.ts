type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  ts: string;
  level: LogLevel;
  scope: string;
  message: string;
  context?: Record<string, unknown>;
}

const isDev =
  typeof process !== "undefined" && process.env.NODE_ENV !== "production";

function emit(
  level: LogLevel,
  scope: string,
  message: string,
  context?: Record<string, unknown>,
) {
  if (!isDev && (level === "debug" || level === "info")) return;
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    scope,
    message,
    ...(context ? { context } : {}),
  };
  const writer =
    level === "error"
      ? globalThis.console.error
      : level === "warn"
        ? globalThis.console.warn
        : globalThis.console.info;
  writer.call(globalThis.console, JSON.stringify(entry));
}

export function createLogger(scope: string) {
  return {
    debug: (message: string, context?: Record<string, unknown>) =>
      emit("debug", scope, message, context),
    info: (message: string, context?: Record<string, unknown>) =>
      emit("info", scope, message, context),
    warn: (message: string, context?: Record<string, unknown>) =>
      emit("warn", scope, message, context),
    error: (message: string, context?: Record<string, unknown>) =>
      emit("error", scope, message, context),
  };
}
