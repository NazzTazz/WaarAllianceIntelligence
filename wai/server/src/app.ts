import cors from "@fastify/cors";
import Fastify from "fastify";
import type { FastifyInstance, FastifyRequest } from "fastify";

import type { AppConfig } from "./config.ts";
import type { Database } from "./database.ts";
import { AppError } from "./errors.ts";
import { registerIngestRoute } from "./ingest.ts";
import { registerRegistrationRoute } from "./registration.ts";
import { registerArmyLedgerRoute } from "./army-ledger.ts";
import { registerEstimateRoute } from "./estimate.ts";
import { registerStatusRoute } from "./status.ts";
import { registerActivationRoutes } from "./activation.ts";
import type { ActivationConfig } from "./activation.ts";
import { WaarWeb } from "./waar.ts";
import { Membership } from "./membership.ts";
import type { MembershipConfig } from "./membership.ts";
import { registerModuleDiscoveryRoute } from "./modules.ts";
import { registerAdminRoutes } from "./admin.ts";
import { registerClientIpRetention } from "./client-activity.ts";
import { registerApiTraffic } from "./api-traffic.ts";
import { registerOperationsRoutes } from "./operations.ts";
import { markApplicationCode } from "./request-identity.ts";

export const LOGGER_REDACT_PATHS = [
  "req.headers.authorization",
  "request.headers.authorization",
  "headers.authorization",
  "authorization",
  "req.headers.cookie",
  "request.headers.cookie",
  "headers.cookie",
  "req.body",
  "request.body",
  "password",
  "*.password",
  "code",
  "*.code",
  "databaseUrl",
  "*.databaseUrl"
] as const;

export interface BuildAppOptions {
  readonly config: AppConfig;
  readonly database: Database;
  readonly logger?: boolean;
  readonly activation?: ActivationConfig;
  readonly waar?: WaarWeb;
  readonly membership?: MembershipConfig;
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
    trustProxy: options.activation?.trustedProxyIps?.length ? [...options.activation.trustedProxyIps] : false,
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

  const bot = options.activation ?? options.membership?.policy;
  const waar = options.waar ?? (bot ? new WaarWeb({
    origin: bot.origin, pseudo: bot.pseudo, password: bot.password, accountId: bot.botId
  }) : undefined);
  const membership = options.membership && waar ? new Membership(options.database, options.membership, waar,
    category => app.log.warn({ category }, "Membership verification deferred")) : undefined;
  registerRegistrationRoute(app, options.database, membership);
  registerActivationRoutes(app, options.database, options.activation, waar, Boolean(membership), options.membership?.intervalSeconds);
  registerIngestRoute(app, options.database, membership);
  registerStatusRoute(app, options.database, membership);
  registerEstimateRoute(app, options.database, membership);
  registerArmyLedgerRoute(app, options.database, membership);
  registerModuleDiscoveryRoute(app, options.database);
  registerAdminRoutes(app, options.database, Boolean(options.activation?.trustedProxyIps?.length));
  registerOperationsRoutes(app, options.database, options.config.operationsTarget, waar,options.membership?.intervalSeconds);
  registerClientIpRetention(app, options.database);
  registerApiTraffic(app, options.database);

  app.setNotFoundHandler(async (request, reply) => {
    markApplicationCode(request,"not_found");
    return reply.status(404).send(errorBody(request, "not_found", "route inconnue"));
  });

  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof AppError) {
      markApplicationCode(request,error.code);
      reply.header("cache-control", "private, no-store");
      if (error.code === "membership_pending") reply.header("Retry-After", "30");
      return reply.status(error.statusCode).send(errorBody(request, error.code, error.message));
    }
    const errorType = error instanceof Error ? error.constructor.name : "UnknownError";
    markApplicationCode(request,"internal_error");
    request.log.error({ request_id: request.id, error_type: errorType }, "Unhandled request error");
    return reply.status(500).send(errorBody(request, "internal_error", "erreur interne"));
  });

  app.addHook("onClose", async () => {
    await options.database.end();
  });

  return app;
}
