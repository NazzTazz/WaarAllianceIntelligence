import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migrationUrl = new URL("../migrations/20260809082000_wai_v2_schema.sql", import.meta.url);
const combatModifiersMigrationUrl = new URL("../migrations/20260814090000_army_combat_modifiers.sql", import.meta.url);
const nullablePlayerNamesMigrationUrl = new URL("../migrations/20260814122500_nullable_player_names.sql", import.meta.url);
const tables = [
  "ingestion_credentials", "ingestion_credential_scopes", "raw_events_v2", "observation_conflicts_v2", "combat_reports_v2",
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

test("atomic ingest uses a transaction-scoped lock and a service-role-only RPC", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  assert.match(sql, /create or replace function public\.wai_ingest_v2/i);
  assert.match(sql, /pg_advisory_xact_lock/i);
  assert.match(sql, /security invoker/i);
  assert.match(sql, /revoke all on function public\.wai_ingest_v2\(text, jsonb\) from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.wai_ingest_v2\(text, jsonb\) to service_role/i);
});

test("migration enforces event identity, alliance scope, and credential hashing", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  assert.match(sql, /event_id text primary key/i);
  assert.match(sql, /primary key \(source_player_id, report_id\)/i);
  assert.match(sql, /alliance_key text not null check/i);
  assert.match(sql, /token_hash ~ '\^\[0-9a-f\]\{64\}\$'/i);
});

test("army combat modifiers are persisted with unambiguous morale semantics", async () => {
  const sql = await readFile(combatModifiersMigrationUrl, "utf8");
  assert.match(sql, /add column if not exists boosted boolean not null default false/i);
  assert.match(sql, /add column if not exists barracks_level bigint/i);
  assert.match(sql, /add column if not exists barracks_multiplier numeric\(8, 4\) not null default 1/i);
  assert.match(sql, /update public\.army_snapshots_v2 set moral = null/i);
});

test("player names are optional metadata and synthetic legacy labels are scrubbed", async () => {
  const sql = await readFile(nullablePlayerNamesMigrationUrl, "utf8");
  assert.match(sql, /raw_events_v2[\s\S]+source_player_name drop not null/i);
  assert.match(sql, /player_knowledge_v2[\s\S]+player_name drop not null/i);
  assert.match(sql, /update public\.raw_events_v2[\s\S]+source_player_name = null/i);
  assert.match(sql, /update public\.player_knowledge_v2[\s\S]+player_name = null/i);
});
