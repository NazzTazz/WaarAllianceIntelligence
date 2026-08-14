import { observedPlayerName } from "./contracts.js";

export const firstObservedPlayerName = (rows, field = "player_name") =>
  (rows ?? []).map((row) => observedPlayerName(row?.[field])).find(Boolean) ?? null;

export async function resolvePlayerName(supabase, playerId, observedName) {
  const observed = observedPlayerName(observedName);
  if (observed) return observed;

  const knowledge = await supabase.from("player_knowledge_v2")
    .select("player_name,last_seen_at")
    .eq("player_id", playerId)
    .order("last_seen_at", { ascending: false })
    .limit(100);
  if (knowledge.error) throw knowledge.error;
  const known = firstObservedPlayerName(knowledge.data);
  if (known) return known;

  const history = await supabase.from("raw_events_v2")
    .select("source_player_name,observed_at")
    .eq("source_player_id", playerId)
    .order("observed_at", { ascending: false })
    .limit(500);
  if (history.error) throw history.error;
  return firstObservedPlayerName(history.data, "source_player_name");
}
