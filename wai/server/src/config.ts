import { readFileSync } from "node:fs";

export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export interface AppConfig {
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly allowedOrigin: string;
  readonly logLevel: LogLevel;
  readonly bodyLimit: number;
  readonly poolMax: number;
  readonly databaseConnectTimeoutMs: number;
  readonly operationsTarget: { readonly version: string; readonly url: string } | undefined;
}

export function parseOperationsTarget(env: NodeJS.ProcessEnv): AppConfig["operationsTarget"] {
  const version = env.WAI_OPERATIONS_TARGET_VERSION?.trim();
  const rawUrl = env.WAI_OPERATIONS_TARGET_URL?.trim();
  if (!version && !rawUrl) return undefined;
  const match=version?.match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/);
  if (!version || !rawUrl || !match || [match[1],match[2],match[3]].some(part=>!Number.isSafeInteger(Number(part))) ||
      match[4]?.split(".").some(part=>/^0\d+$/.test(part)))
    throw new Error("Operations target requires a semantic version and HTTPS URL");
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new Error("WAI_OPERATIONS_TARGET_URL is invalid"); }
  const expected=env.WAI_OPERATIONS_STAGE==="staging"
    ? "https://staging.waar-tools.fr/wai/waar-wai-collector.user.js"
    : "https://static.waar-tools.fr/wai/waar-wai-collector.user.js";
  if (env.WAI_OPERATIONS_STAGE && !["production","staging"].includes(env.WAI_OPERATIONS_STAGE))
    throw new Error("WAI_OPERATIONS_STAGE must be production or staging");
  if (url.href !== expected || rawUrl !== expected)
    throw new Error("WAI_OPERATIONS_TARGET_URL must match the published environment URL");
  return { version, url: url.href };
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const direct = env[name]?.trim();
  const file = env[`${name}_FILE`]?.trim();
  if (direct && file) throw new Error(`${name} and ${name}_FILE are mutually exclusive`);
  let value = direct;
  if (file) {
    try {
      value = readFileSync(file, "utf8").trim();
    } catch {
      throw new Error(`${name}_FILE cannot be read`);
    }
  }
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function boundedInteger(raw: string | undefined, name: string, fallback: number, minimum: number, maximum: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

function databaseUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) || !parsed.hostname || !parsed.username || parsed.pathname === "/") {
    throw new Error("DATABASE_URL must include a PostgreSQL host, user and database");
  }
  return raw;
}

function httpsOrigin(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("WAI_ALLOWED_ORIGIN must be a valid HTTPS origin");
  }
  if (parsed.protocol !== "https:" || parsed.origin !== raw || parsed.username || parsed.password) {
    throw new Error("WAI_ALLOWED_ORIGIN must be an HTTPS origin without path or credentials");
  }
  return parsed.origin;
}

function logLevel(raw: string | undefined): LogLevel {
  const candidate = raw?.trim() || "info";
  if (!LOG_LEVELS.includes(candidate as LogLevel)) {
    throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(", ")}`);
  }
  return candidate as LogLevel;
}

export function parseConfig(env: NodeJS.ProcessEnv): AppConfig {
  return Object.freeze({
    host: env.HOST?.trim() || "0.0.0.0",
    port: boundedInteger(env.PORT, "PORT", 3000, 1, 65_535),
    databaseUrl: databaseUrl(required(env, "DATABASE_URL")),
    allowedOrigin: httpsOrigin(required(env, "WAI_ALLOWED_ORIGIN")),
    logLevel: logLevel(env.LOG_LEVEL),
    bodyLimit: boundedInteger(env.WAI_BODY_LIMIT, "WAI_BODY_LIMIT", 1_048_576, 1_024, 10_485_760),
    poolMax: boundedInteger(env.PG_POOL_MAX, "PG_POOL_MAX", 10, 1, 50),
    databaseConnectTimeoutMs: boundedInteger(
      env.PG_CONNECT_TIMEOUT_MS,
      "PG_CONNECT_TIMEOUT_MS",
      5_000,
      100,
      60_000
    ),
    operationsTarget: parseOperationsTarget(env)
  });
}
