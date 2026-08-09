import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migrationUrl = new URL("../migrations/20260809082000_wai_v2_schema.sql", import.meta.url);
const tables = [
  "ingestion_credentials", "raw_events_v2", "observation_conflicts_v2", "combat_reports_v2",
  "spy_reports_v2", "army_snapshots_v2", "mine_snapshots_v2", "player_knowledge_v2",
];

test("migration defines every WAI table with RLS and no browser-role grants", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  for (const table of tables) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}\\b`, "i"), `${table} must be created`);
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, "i"), `${table} must enable RLS`);
    assert.match(sql, new RegExp(`revoke all on table public\\.${table} from anon, authenticated`, "i"), `${table} must not be exposed`);
  }
  assert.doesNotMatch(sql, /security\s+definer/i);
  assert.doesNotMatch(sql, /create\s+policy[\s\S]+using\s*\(\s*true\s*\)/i);
});

test("migration enforces event identity, alliance scope, and credential hashing", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  assert.match(sql, /event_id text primary key/i);
  assert.match(sql, /primary key \(source_player_id, report_id\)/i);
  assert.match(sql, /alliance_key text not null check/i);
  assert.match(sql, /token_hash ~ '\^\[0-9a-f\]\{64\}\$'/i);
});
