import { isIP } from "node:net";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Database } from "./database.ts";

type ActivityAction = "status" | "ingest";

const EXPIRE_IPS = `delete from wai_internal.client_ip_daily
  where day < (clock_timestamp() at time zone 'UTC')::date - 29`;

export async function recordClientActivity(
  database: Database,
  request: FastifyRequest,
  playerId: number,
  action: ActivityAction,
  clientVersion = "inconnue",
  acceptedEvents = 0
): Promise<void> {
  try {
    const version = clientVersion.trim().slice(0, 40) || "inconnue";
    await database.query(
      `insert into wai_internal.client_usage_daily
         (day, player_id, action, client_version, requests, accepted_events, first_seen_at, last_seen_at)
       values ((clock_timestamp() at time zone 'UTC')::date, $1, $2, $3, 1, $4, clock_timestamp(), clock_timestamp())
       on conflict (day, player_id, action, client_version) do update set
         requests = client_usage_daily.requests + 1,
         accepted_events = client_usage_daily.accepted_events + excluded.accepted_events,
         last_seen_at = excluded.last_seen_at`,
      [playerId, action, version, acceptedEvents]
    );
    // Behind Caddy, an untrusted forwarding header would otherwise attribute its IP to every player.
    if (request.ips?.length && isIP(request.ip)) {
      await database.query(
        `insert into wai_internal.client_ip_daily
           (day, player_id, ip, requests, first_seen_at, last_seen_at)
         values ((clock_timestamp() at time zone 'UTC')::date, $1, $2::inet, 1, clock_timestamp(), clock_timestamp())
         on conflict (day, player_id, ip) do update set
           requests = client_ip_daily.requests + 1,
           last_seen_at = excluded.last_seen_at`,
        [playerId, request.ip]
      );
    }
  } catch (error) {
    request.log.warn({ error_type: error instanceof Error ? error.constructor.name : "UnknownError" }, "Client activity recording failed");
  }
}

export function registerClientIpRetention(app: FastifyInstance, database: Database): void {
  const purge = () => void database.query(EXPIRE_IPS).catch(error => {
    app.log.warn({ error_type: error instanceof Error ? error.constructor.name : "UnknownError" }, "Client IP expiry failed");
  });
  const timer = setInterval(purge, 60 * 60 * 1000);
  timer.unref();
  app.addHook("onClose", async () => clearInterval(timer));
}
