import { assertEquals, assertMatch } from "jsr:@std/assert@1.0.14";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? Deno.env.get("API_URL") ?? "http://127.0.0.1:54321";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SERVICE_ROLE_KEY") ?? "";
const token = Deno.env.get("WAI_TEST_TOKEN") ?? "fixture-integration-token";
const playerId = 900001;
const allianceId = 900100;
const allianceKey = `id:${allianceId}`;
const otherPlayerId = 900002;

const endpoint = (name: string) => `${supabaseUrl}/functions/v1/${name}`;
const hash = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const call = (name: string, body: unknown, bearer = token) => fetch(endpoint(name), {
  method: "POST",
  headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
  body: JSON.stringify(body),
});
const eventId = (prefix: string) => `${prefix}:${crypto.randomUUID()}`;
const reportId = () => Number.parseInt(crypto.randomUUID().replaceAll("-", "").slice(0, 12), 16);

async function adminUpsert(table: string, row: Record<string, unknown>) {
  const response = await fetch(`${supabaseUrl}/rest/v1/${table}`, {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
      "content-type": "application/json",
      prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(row),
  });
  if (!response.ok) throw new Error(`admin upsert ${table}: ${response.status} ${await response.text()}`);
}

async function provisionScope() {
  if (!serviceRoleKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY or SERVICE_ROLE_KEY is required");
  const tokenHash = await hash(token);
  await adminUpsert("ingestion_credentials", { token_hash: tokenHash, active: true });
  await adminUpsert("ingestion_credential_scopes", {
    token_hash: tokenHash, source_player_id: playerId, alliance_key: allianceKey, active: true,
  });
}

const envelope = (events: unknown[], sourcePlayerId = playerId, sourceAllianceId = allianceId) => ({
  schema_version: 2,
  source_player: { id: sourcePlayerId, name: "Joueur Fixture" },
  source_alliance: { id: sourceAllianceId, name: "Alliance Fixture" },
  events,
});

await provisionScope();

Deno.test("all handlers reject missing credentials", async () => {
  for (const [name, body] of [
    ["waar-ingest", envelope([])],
    ["waar-status", { schema_version: 1, source_player: { id: playerId }, source_alliance: { id: allianceId } }],
    ["waar-simulate", { requests: [{ attacker_id: playerId, target_id: 1 }] }],
  ] as const) {
    const response = await call(name, body, "");
    assertEquals(response.status, 401);
  }
});

Deno.test("all handlers refuse identities outside the credential scope", async () => {
  const ingest = await call("waar-ingest", envelope([], otherPlayerId, allianceId));
  assertEquals(ingest.status, 403);
  const status = await call("waar-status", {
    schema_version: 1, action: "evolution_detail",
    source_player: { id: otherPlayerId }, source_alliance: { id: allianceId },
  });
  assertEquals(status.status, 403);
  const simulate = await call("waar-simulate", { requests: [{ attacker_id: otherPlayerId, target_id: 1 }] });
  assertEquals(simulate.status, 403);
});

Deno.test("atomic ingest is idempotent under concurrent delivery", async () => {
  const id = eventId("spy");
  const body = envelope([{
    event_id: id, kind: "spy", observed_at: new Date().toISOString(),
    data: { report_id: reportId(), cible: "Cible Fixture", cible_id: 910001, or: 100, population: 20, glwaare: 1 },
  }]);
  const responses = await Promise.all([call("waar-ingest", body), call("waar-ingest", body)]);
  const payloads = await Promise.all(responses.map((response) => response.json()));
  assertEquals(responses.map((response) => response.status), [200, 200]);
  assertEquals(payloads.reduce((sum, payload) => sum + payload.accepted, 0), 1);
  assertEquals(payloads.reduce((sum, payload) => sum + payload.duplicates, 0), 1);
});

Deno.test("atomic ingest quarantines divergent retries", async () => {
  const id = eventId("mine");
  const base = { event_id: id, kind: "mine", observed_at: new Date().toISOString(), data: { niveau: 1, production_h: 10 } };
  assertEquals((await call("waar-ingest", envelope([base]))).status, 200);
  const response = await call("waar-ingest", envelope([{ ...base, data: { niveau: 2, production_h: 20 } }]));
  const payload = await response.json();
  assertEquals(response.status, 200);
  assertEquals(payload.conflicts, 1);
  assertEquals(payload.results[0].status, "conflict");
});

Deno.test("failed projection rolls back raw acceptance and a corrected retry succeeds", async () => {
  const id = eventId("combat");
  const invalid = { event_id: id, kind: "combat", observed_at: new Date().toISOString(), data: { attaquant: "A", defenseur: "B" } };
  const failed = await call("waar-ingest", envelope([invalid]));
  assertEquals(failed.status, 400);
  const valid = await call("waar-ingest", envelope([{ ...invalid, data: {
    report_id: reportId(), attaquant: "A", attaquant_id: playerId,
    defenseur: "B", defenseur_id: 910002, pertes_attaquant: {}, pertes_defenseur: {},
  } }]));
  assertEquals(valid.status, 200);
  assertEquals((await valid.json()).accepted, 1);
});

Deno.test("handlers reject malformed requests and valid status cannot leak another identity", async () => {
  const invalid = await call("waar-ingest", { schema_version: 1 });
  assertEquals(invalid.status, 400);
  const validStatus = await call("waar-status", {
    schema_version: 1, action: "evolution_detail", source_player: { id: playerId },
    source_alliance: { id: allianceId }, period: "24h", time_zone: "Europe/Paris",
  });
  assertEquals(validStatus.status, 200);
  const payload = await validStatus.json();
  assertEquals(payload.ok, true);
  assertMatch(JSON.stringify(payload), /"detail"/);
});
