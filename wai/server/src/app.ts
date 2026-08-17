import cors from "@fastify/cors";
import Fastify from "fastify";
import type { FastifyInstance, FastifyRequest } from "fastify";

import type { AppConfig } from "./config.ts";
import type { Database } from "./database.ts";
import { AppError } from "./errors.ts";
import { registerIngestRoute } from "./ingest.ts";
import { registerRegistrationRoute } from "./registration.ts";
import { registerSimulateRoute } from "./simulate.ts";
import { registerStatusRoute } from "./status.ts";

export const LOGGER_REDACT_PATHS = [
  "req.headers.authorization",
  "request.headers.authorization",
  "headers.authorization",
  "authorization",
  "databaseUrl",
  "*.databaseUrl"
] as const;

export interface BuildAppOptions {
  readonly config: AppConfig;
  readonly database: Database;
  readonly logger?: boolean;
}

function errorBody(request: FastifyRequest, code: string, message: string) {
  return {
    ok: false,
    error: {
      code,
      message,
      request_id: request.id
    }
  };
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: options.config.bodyLimit,
    logger: options.logger === false ? false : {
      level: options.config.logLevel,
      redact: {
        paths: [...LOGGER_REDACT_PATHS],
        censor: "[REDACTED]"
      }
    }
  });

  await app.register(cors, {
    origin(origin, callback) {
      callback(null, origin === options.config.allowedOrigin);
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["authorization", "content-type"],
    strictPreflight: true
  });

  app.get("/health", async () => ({ ok: true, status: "ok" }));

  app.get("/ready", async (request, reply) => {
    try {
      await options.database.query("select 1 as ready");
      return { ok: true, status: "ready" };
    } catch {
      request.log.warn({ request_id: request.id }, "PostgreSQL readiness check failed");
      return reply.status(503).send(errorBody(request, "database_unavailable", "service indisponible"));
    }
  });

  registerRegistrationRoute(app, options.database);
  registerIngestRoute(app, options.database);
  registerStatusRoute(app, options.database);
  registerSimulateRoute(app, options.database);

  app.setNotFoundHandler(async (request, reply) => {
    return reply.status(404).send(errorBody(request, "not_found", "route inconnue"));
  });

  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send(errorBody(request, error.code, error.message));
    }
    const errorType = error instanceof Error ? error.constructor.name : "UnknownError";
    request.log.error({ request_id: request.id, error_type: errorType }, "Unhandled request error");
    return reply.status(500).send(errorBody(request, "internal_error", "erreur interne"));
  });

  app.addHook("onClose", async () => {
    await options.database.end();
  });

  return app;
}
