import test from "node:test";
import assert from "node:assert/strict";
import { firstObservedPlayerName, resolvePlayerName } from "../functions/_shared/player-identity.js";

function query(result) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => Promise.resolve(result),
  };
  return chain;
}

function database(rowsByTable) {
  const calls = [];
  return {
    calls,
    from(table) {
      calls.push(table);
      return query({ data: rowsByTable[table] ?? [], error: null });
    },
  };
}

test("a newly observed real name wins without querying storage", async () => {
  const db = database({});
  assert.equal(await resolvePlayerName(db, 958, "Nazz"), "Nazz");
  assert.deepEqual(db.calls, []);
});

test("a synthetic name preserves the canonical name already stored", async () => {
  const db = database({
    player_knowledge_v2: [
      { player_name: "Joueur 958" },
      { player_name: "Nazz" },
    ],
  });
  assert.equal(await resolvePlayerName(db, 958, "Joueur 958"), "Nazz");
  assert.deepEqual(db.calls, ["player_knowledge_v2"]);
});

test("raw event history repairs a player knowledge row polluted by a fallback", async () => {
  const db = database({
    player_knowledge_v2: [{ player_name: "Joueur 958" }],
    raw_events_v2: [
      { source_player_name: "Joueur 958" },
      { source_player_name: "Nazz" },
    ],
  });
  assert.equal(await resolvePlayerName(db, 958, null), "Nazz");
  assert.deepEqual(db.calls, ["player_knowledge_v2", "raw_events_v2"]);
});

test("firstObservedPlayerName ignores empty and synthetic labels", () => {
  assert.equal(firstObservedPlayerName([
    { player_name: null }, { player_name: "Joueur 958" }, { player_name: "Nazz" },
  ]), "Nazz");
});
