import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Database } from "./database.ts";
import { applicationCode, verifiedPlayer } from "./request-identity.ts";

type TrafficMetric = "in" | "out" | "error" | "estimate" | "stats";

const WRITE_ROUTES = new Set([
  "/v1/ingest",
  "/v1/modules/wai-collector/api/ingest",
  "/v1/register",
  "/v1/activation/request",
  "/v1/activation/confirm",
  "/v1/modules/wai-admin/api/mutate"
]);

export function trafficMetrics(request: Pick<FastifyRequest, "url" | "method" | "body">, statusCode: number): TrafficMetric[] {
  const path = request.url.split("?", 1)[0] ?? "";
  if (!path.startsWith("/v1/") || request.method === "OPTIONS") return [];
  if (statusCode >= 400) return ["error"];
  if (statusCode < 200 || statusCode >= 300) return [];

  const direction: TrafficMetric = WRITE_ROUTES.has(path) ? "in" : "out";
  if (path === "/v1/modules/wai-estimate/api/calculate") return [direction, "estimate"];
  if (path === "/v1/status" && request.body && typeof request.body === "object"
    && "action" in request.body && request.body.action === "evolution_detail") {
    return [direction, "stats"];
  }
  return [direction];
}

export function registerApiTraffic(app: FastifyInstance, database: Database): void {
  let telemetryGapAt:Date|null=null;
  let detailGapOpen=false,countersGapOpen=false;
  app.addHook("onResponse", async (request, reply) => {
    const metrics = trafficMetrics(request, reply.statusCode);
    if (!metrics.length) return;
    if (reply.statusCode >= 400 && reply.statusCode <= 599) {
      const route = request.routeOptions.url ?? "/v1/*";
      try{
        await database.query(
          "insert into wai_internal.api_error_events(player_id,status_code,route,method,application_code,request_id) values($1,$2,$3,$4,$5,$6)",
          [verifiedPlayer(request),reply.statusCode,route.slice(0,120),request.method,applicationCode(request),String(request.id).slice(0,100)]
        );
        detailGapOpen=false;
      }catch(error){
        detailGapOpen=true;
        telemetryGapAt??=new Date();
        request.log.warn({error_type:error instanceof Error?error.constructor.name:"UnknownError"},
          "Operations error detail recording failed");
      }
    }
    try {
      await database.query(
        `insert into wai_internal.api_traffic_daily(day,metric,requests,last_error_at)
         select (clock_timestamp() at time zone 'UTC')::date, metric, 1,
                case when metric='error' then clock_timestamp() end
           from unnest($1::text[]) as metrics(metric)
         on conflict(day,metric) do update set
           requests=api_traffic_daily.requests+1,
           last_error_at=greatest(api_traffic_daily.last_error_at,excluded.last_error_at)`,
        [metrics]
      );
      await database.query(
        `insert into wai_internal.api_traffic_minute(minute,metric,requests)
         select date_trunc('minute',clock_timestamp()), metric, 1
           from unnest($1::text[]) as metrics(metric)
         on conflict(minute,metric) do update set
           requests=api_traffic_minute.requests+1`,
        [metrics]
      );
      countersGapOpen=false;
    } catch (error) {
      countersGapOpen=true;
      telemetryGapAt??=new Date();
      request.log.warn({ error_type: error instanceof Error ? error.constructor.name : "UnknownError" },
        "API traffic recording failed");
    }
    if(telemetryGapAt&&!detailGapOpen&&!countersGapOpen){
      try{
        await database.query("update wai_internal.operations_coverage set last_gap_started_at=$1,last_gap_closed_at=clock_timestamp() where singleton",[telemetryGapAt]);
        telemetryGapAt=null;
      }catch(error){
        request.log.warn({error_type:error instanceof Error?error.constructor.name:"UnknownError"},
          "Operations coverage recovery recording failed");
      }
    }
  });
  const purge = () => void database.query(
    "delete from wai_internal.api_traffic_minute where minute < clock_timestamp() - interval '48 hours'"
  ).catch(error => {
    app.log.warn({ error_type: error instanceof Error ? error.constructor.name : "UnknownError" },
      "API minute traffic expiry failed");
  });
  const timer = setInterval(purge, 60 * 60 * 1000);
  const errorPurge = setInterval(() => void database.query(
    "delete from wai_internal.api_error_events where occurred_at < clock_timestamp() - interval '7 days'"
  ).catch(error => app.log.warn({error_type:error instanceof Error?error.constructor.name:"UnknownError"},"Operations error expiry failed")),60*60*1000);
  timer.unref();
  errorPurge.unref();
  app.addHook("onClose", async () => {clearInterval(timer);clearInterval(errorPurge);});
}
