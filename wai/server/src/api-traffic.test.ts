import assert from "node:assert/strict";
import test from "node:test";
import type { FastifyRequest } from "fastify";
import { trafficMetrics } from "./api-traffic.ts";

const request = (url: string, method = "POST", body: unknown = undefined) =>
  ({ url, method, body }) as Pick<FastifyRequest, "url" | "method" | "body">;

test("API traffic keeps response counts separate from served frames", () => {
  assert.deepEqual(trafficMetrics(request("/v1/ingest"), 200), ["in"]);
  assert.deepEqual(trafficMetrics(request("/v1/modules/wai-collector/api/ingest"), 200), ["in"]);
  assert.deepEqual(trafficMetrics(request("/v1/status", "POST", { action: "current" }), 200), ["out"]);
  assert.deepEqual(trafficMetrics(request("/v1/status", "POST", { action: "evolution_detail" }), 200), ["out", "stats"]);
  assert.deepEqual(trafficMetrics(request("/v1/modules/wai-estimate/api/calculate"), 200), ["out", "estimate"]);
  assert.deepEqual(trafficMetrics(request("/v1/modules/wai-admin/api/analytics", "GET"), 200), ["out"]);
});

test("unauthorized and failed API calls count as errors without retaining their paths", () => {
  assert.deepEqual(trafficMetrics(request("/v1/status?token=ignored"), 401), ["error"]);
  assert.deepEqual(trafficMetrics(request("/v1/unknown"), 404), ["error"]);
  assert.deepEqual(trafficMetrics(request("/v1/simulate"), 410), ["error"]);
  assert.deepEqual(trafficMetrics(request("/v1/modules/wai-estimate/api/calculate"), 500), ["error"]);
  assert.deepEqual(trafficMetrics(request("/ready", "GET"), 200), []);
  assert.deepEqual(trafficMetrics(request("/v1/status", "OPTIONS"), 204), []);
});
