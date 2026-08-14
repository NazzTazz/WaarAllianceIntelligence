import type { QueryResultRow } from "pg";

import type { Queryable } from "./auth.ts";
import { observedPlayerName } from "./ingest-contract.ts";

interface KnowledgeNameRow extends QueryResultRow {
  player_name: string | null;
}

interface HistoryNameRow extends QueryResultRow {
  source_player_name: string | null;
}

export async function resolvePlayerName(
  database: Queryable,
  playerId: number,
  observedName: string | null
): Promise<string | null> {
  const observed = observedPlayerName(observedName);
  if (observed) return observed;

  const knowledge = await database.query<KnowledgeNameRow>(
    `select player_name
       from public.player_knowledge_v2
      where player_id = $1
      order by last_seen_at desc
      limit 100`,
    [playerId]
  );
  const known = knowledge.rows.map((row) => observedPlayerName(row.player_name)).find(Boolean);
  if (known) return known;

  const history = await database.query<HistoryNameRow>(
    `select source_player_name
       from public.raw_events_v2
      where source_player_id = $1
      order by observed_at desc
      limit 500`,
    [playerId]
  );
  return history.rows.map((row) => observedPlayerName(row.source_player_name)).find(Boolean) ?? null;
}
