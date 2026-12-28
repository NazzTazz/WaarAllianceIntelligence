import type { QueryResultRow } from "pg";

import type { Database } from "./database.ts";

interface EraRow extends QueryResultRow { starts_ms: number }

/** SQL predicate for snapshots (army, mine). Scalar subqueries are evaluated once per query. */
export const SNAPSHOT_IN_ERA = "observed_at >= (select wai_internal.current_era_start())";

/** SQL predicate for combat and spy reports, which may be collected after the era they belong to. */
export const REPORT_IN_ERA = `${SNAPSHOT_IN_ERA}
  and coalesce(wai_internal.waar_time_key(occurred_at) collate "C" >= (select wai_internal.current_era_key()), true)`;

/** Start of the current era in epoch milliseconds, or -Infinity when no era is registered. */
export async function currentEraStart(database: Database): Promise<number> {
  const result = await database.query<EraRow>(
    "select (extract(epoch from wai_internal.current_era_start()) * 1000)::float8 as starts_ms"
  );
  return Number(result.rows[0]?.starts_ms ?? -Infinity);
}
