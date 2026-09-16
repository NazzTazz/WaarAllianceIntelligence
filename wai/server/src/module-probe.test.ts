import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { FastifyInstance } from "fastify";

test("the documented probe serves discovery, matching code and identity proof", async () => {
  const probeUrl = new URL("../../tools/module-probe.mjs", import.meta.url);
  const { buildModuleProbe } = await import(probeUrl.href) as {
    buildModuleProbe: () => Promise<FastifyInstance>;
  };
  const app = await buildModuleProbe();
  try {
    const headers = { authorization: "Bearer " + "a".repeat(64) };
    const discovery = await app.inject({ method: "GET", url: "/v1/modules", headers });
    assert.equal(discovery.statusCode, 200, discovery.body);
    const { modules } = discovery.json();
    assert.equal(modules.length, 1);
    const descriptor = modules[0];
    const codeUrl = `/v1/modules/${descriptor.id}/${descriptor.version}/code`;
    const proofUrl = `/v1/modules/${descriptor.id}/proof`;
    const code = await app.inject({ method: "GET", url: codeUrl, headers });
    assert.equal(code.statusCode, 200, code.body);
    assert.equal(createHash("sha256").update(code.body).digest("hex"), descriptor.sha256);
    assert.match(String(code.headers["content-type"]), /^text\/javascript/);
    const proof = await app.inject({ method: "GET", url: proofUrl, headers });
    assert.equal(proof.statusCode, 200, proof.body);
    assert.deepEqual(proof.json(), {
      ok: true, module: descriptor.id, module_version: descriptor.version,
      host_contract_version: descriptor.host_contract_version,
      player_id: 900001, role: "maintainer"
    });
    const script = await app.inject({ method: "GET", url: "/probe.user.js" });
    assert.equal(script.statusCode, 200);
    assert.match(script.body, /Tester le module distant WAI/);
    for (const url of ["/v1/modules", codeUrl, proofUrl]) {
      const refused = await app.inject({ method: "GET", url,
        headers: { authorization: "Bearer " + "b".repeat(64) } });
      assert.equal(refused.statusCode, 401);
    }
  } finally {
    await app.close();
  }
});
