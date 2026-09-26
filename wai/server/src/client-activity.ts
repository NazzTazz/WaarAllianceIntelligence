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
    await database.query(
      `insert into wai_internal.client_observations(player_id,client_version,version_at,last_activity_at)
       values($1,$2::text,case when $2::text is null then null else clock_timestamp() end,clock_timestamp())
       on conflict(player_id) do update set
         last_activity_at=greatest(excluded.last_activity_at,client_observations.last_activity_at),
         client_version=case when excluded.version_at>client_observations.version_at or client_observations.version_at is null
           then excluded.client_version else client_observations.client_version end,
         version_conflict=case when excluded.version_at is null or excluded.version_at<client_observations.version_at
           then client_observations.version_conflict
           when excluded.version_at=client_observations.version_at and excluded.client_version is distinct from client_observations.client_version
           then true else false end,
         version_at=greatest(excluded.version_at,client_observations.version_at)`,
      [playerId,version === "inconnue" ? null : version]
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
