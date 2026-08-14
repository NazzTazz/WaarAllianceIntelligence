import { assertEquals, assertMatch } from "jsr:@std/assert@1.0.14";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? Deno.env.get("API_URL") ?? "http://127.0.0.1:54321";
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

async function responsePayload(response: Response) {
  const raw = await response.text();
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

function statusMessage(expected: number, actual: number, payload: unknown) {
  return `expected HTTP ${expected}, got ${actual}: ${JSON.stringify(payload)}`;
}

const envelope = (events: unknown[], sourcePlayerId = playerId, sourceAllianceId = allianceId) => ({
  schema_version: 2,
  source_player: { id: sourcePlayerId, name: "Joueur Fixture" },
  source_alliance: { id: sourceAllianceId, name: "Alliance Fixture" },
  events,
});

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

Deno.test("a first ID-only observation is ingested without inventing a display name", async () => {
  const id = eventId("id-only");
  const ingest = await call("waar-ingest", {
    ...envelope([{
      event_id: id,
      kind: "mine",
      observed_at: new Date().toISOString(),
      data: { niveau: 1, production_h: 10 },
    }]),
    source_player: { id: playerId, name: null },
  });
  const ingestPayload = await responsePayload(ingest);
  assertEquals(ingest.status, 200, statusMessage(200, ingest.status, ingestPayload));
  assertEquals(ingestPayload.accepted, 1);

  const status = await call("waar-status", {
    schema_version: 1,
    source_player: { id: playerId, name: null },
    source_alliance: { id: allianceId, name: "Alliance Fixture" },
    client: { version: "3.0.0-rc.14" },
  });
  const statusPayload = await responsePayload(status);
  assertEquals(status.status, 200, statusMessage(200, status.status, statusPayload));
  assertEquals(statusPayload.currentPlayer.name, null);
});

Deno.test("atomic ingest is idempotent under concurrent delivery", async () => {
  const id = eventId("spy");
  const body = envelope([{
    event_id: id, kind: "spy", observed_at: new Date().toISOString(),
    data: { report_id: reportId(), cible: "Cible Fixture", cible_id: 910001, or: 100, population: 20, glwaare: 1 },
  }]);
  const responses = await Promise.all([call("waar-ingest", body), call("waar-ingest", body)]);
  const payloads = await Promise.all(responses.map(responsePayload));
  assertEquals(responses.map((response) => response.status), [200, 200],
    statusMessage(200, responses.find((response) => response.status !== 200)?.status ?? 200,
      payloads.find((_, index) => responses[index].status !== 200) ?? payloads));
  assertEquals(payloads.reduce((sum, payload) => sum + payload.accepted, 0), 1);
  assertEquals(payloads.reduce((sum, payload) => sum + payload.duplicates, 0), 1);
});

Deno.test("atomic ingest quarantines divergent retries", async () => {
  const id = eventId("mine");
  const base = { event_id: id, kind: "mine", observed_at: new Date().toISOString(), data: { niveau: 1, production_h: 10 } };
  const first = await call("waar-ingest", envelope([base]));
  const firstPayload = await responsePayload(first);
  assertEquals(first.status, 200, statusMessage(200, first.status, firstPayload));
  const response = await call("waar-ingest", envelope([{ ...base, data: { niveau: 2, production_h: 20 } }]));
  const payload = await responsePayload(response);
  assertEquals(response.status, 200, statusMessage(200, response.status, payload));
  assertEquals(payload.conflicts, 1);
  assertEquals(payload.results[0].status, "conflict");
});

Deno.test("failed projection rolls back raw acceptance and a corrected retry succeeds", async () => {
  const id = eventId("combat");
  const invalid = { event_id: id, kind: "combat", observed_at: new Date().toISOString(), data: { attaquant: "A", defenseur: "B" } };
  const failed = await call("waar-ingest", envelope([invalid]));
  const failedPayload = await responsePayload(failed);
  assertEquals(failed.status, 400, statusMessage(400, failed.status, failedPayload));
  const valid = await call("waar-ingest", envelope([{ ...invalid, data: {
    report_id: reportId(), attaquant: "A", attaquant_id: playerId,
    defenseur: "B", defenseur_id: 910002, pertes_attaquant: {}, pertes_defenseur: {},
  } }]));
  const validPayload = await responsePayload(valid);
  assertEquals(valid.status, 200, statusMessage(200, valid.status, validPayload));
  assertEquals(validPayload.accepted, 1);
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

Deno.test("status restores the stored pseudo when the current page only knows the player id", async () => {
  const id = eventId("identity");
  const ingest = await call("waar-ingest", envelope([{
    event_id: id,
    kind: "mine",
    observed_at: new Date().toISOString(),
    data: { niveau: 1, production_h: 10 },
  }]));
  const ingestPayload = await responsePayload(ingest);
  assertEquals(ingest.status, 200, statusMessage(200, ingest.status, ingestPayload));

  const status = await call("waar-status", {
    schema_version: 1,
    source_player: { id: playerId, name: `Joueur ${playerId}` },
    source_alliance: { id: allianceId, name: "Alliance Fixture" },
    client: { version: "3.0.0-rc.14" },
    observations: { identity: { observed_at: new Date().toISOString() } },
  });
  const payload = await responsePayload(status);
  assertEquals(status.status, 200, statusMessage(200, status.status, payload));
  assertEquals(payload.currentPlayer.name, "Joueur Fixture");
});
