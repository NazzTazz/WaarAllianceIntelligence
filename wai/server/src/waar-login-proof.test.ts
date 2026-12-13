import assert from "node:assert/strict";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import test from "node:test";
import { WaarWeb, parseWorkChallenge, solveWorkChallenge, workProof } from "./waar.ts";

const policy = { botId: 900099, pseudo: "BotFixture", password: "fixture-password", origin: "https://waar.me" };
const menu = '<div id="menu_joueur"><a href="/profil/900099">Avatar</a></div>';
const profile = menu + '<div id="contenu_connecte"><div class="col-12"><h2>Profil de JoueurFixture</h2></div><div class="col-md-4"><table><tr><td>0</td></tr><tr><td>Sans Alliance</td></tr></table></div></div>';
const widget = '<human-check challenge="/verification/challenge" name="verification" display="invisible"></human-check>';

type Parameters = Record<string, unknown>;

function issue(overrides: Parameters = {}): { parameters: Parameters; signature: string } {
  return {
    parameters: {
      algorithm: "PBKDF2/SHA-256", cost: 20, keyLength: 32, keyPrefix: "00",
      nonce: randomBytes(16).toString("hex"), salt: randomBytes(16).toString("hex"),
      expiresAt: Math.floor(Date.now() / 1000) + 600, data: { iat: Date.now() * 1000 },
      ...overrides
    },
    signature: "synthetic-signature"
  };
}

function derive(parameters: Parameters, counter: number): string {
  const nonce = Buffer.from(String(parameters.nonce), "hex");
  const password = Buffer.alloc(nonce.length + 4);
  nonce.copy(password);
  password.writeUInt32BE(counter, nonce.length);
  return pbkdf2Sync(password, Buffer.from(String(parameters.salt), "hex"), Number(parameters.cost), Number(parameters.keyLength), "sha256").toString("hex");
}

interface FixtureOptions {
  loginExtra?: string;
  challengeType?: string;
  challengeStatus?: number;
  challenge?: () => unknown;
}

// The fixture plays the server side of the contract: it accepts the login only when the proof
// returns the issued challenge untouched together with a counter that really solves it.
async function fixture(options: FixtureOptions = {}) {
  let issued: { parameters: Parameters; signature: string } | null = null;
  let logins = 0, loginPosts = 0, challenges = 0, proofs = 0;
  const server = createServer(async (request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const form = new URLSearchParams(Buffer.concat(chunks).toString());
    if (request.url === "/") {
      response.setHeader("set-cookie", "prelogin=fixture; Secure; HttpOnly; Path=/");
      return response.end('<form action="/login" method="post"><input name="_csrf_token" value="csrf-fixture">' + (options.loginExtra ?? widget) + "</form>");
    }
    if (request.url === "/verification/challenge" && request.method === "GET") {
      challenges++;
      assert.match(request.headers.cookie ?? "", /prelogin=fixture/);
      assert.doesNotMatch(request.headers.cookie ?? "", /session=/);
      response.statusCode = options.challengeStatus ?? 200;
      if (response.statusCode === 302) response.setHeader("location", "/");
      response.setHeader("content-type", options.challengeType ?? "application/json");
      issued = issue();
      return response.end(JSON.stringify(options.challenge ? options.challenge() : issued));
    }
    if (request.url === "/login" && request.method === "POST") {
      loginPosts++;
      assert.equal(form.get("_csrf_token"), "csrf-fixture");
      assert.equal(form.get("pseudo"), policy.pseudo);
      assert.equal(form.get("password"), policy.password);
      const proof = form.get("verification");
      if (proof !== null) {
        proofs++;
        const payload = JSON.parse(Buffer.from(proof, "base64").toString("utf8")) as { challenge: unknown; solution: { counter: number; derivedKey: string; time: number } };
        assert.ok(issued);
        assert.deepEqual(payload.challenge, issued);
        assert.equal(payload.solution.derivedKey, derive(issued.parameters, payload.solution.counter));
        assert.ok(payload.solution.derivedKey.startsWith(String(issued.parameters.keyPrefix)));
        assert.ok(Number.isSafeInteger(payload.solution.time) && payload.solution.time >= 0);
      } else if (!options.loginExtra && options.loginExtra !== "") {
        return response.end('<form action="/login" method="post"><input name="_csrf_token" value="csrf-fixture"></form>');
      }
      logins++;
      response.setHeader("set-cookie", "session=fixture; Secure; HttpOnly; Path=/");
      return response.end(menu);
    }
    if (request.url?.startsWith("/profil/")) return response.end(profile);
    response.statusCode = 404; response.end();
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const local = `http://127.0.0.1:${address.port}`;
  const requested: string[] = [];
  const transport: typeof fetch = (input, init) => {
    const url = new URL(String(input));
    requested.push(url.origin + url.pathname);
    return fetch(local + url.pathname, init);
  };
  const adapter = new WaarWeb({ origin: policy.origin, pseudo: policy.pseudo, password: policy.password, accountId: policy.botId }, transport);
  return {
    adapter, requested,
    logins: () => logins, loginPosts: () => loginPosts, challenges: () => challenges, proofs: () => proofs,
    close: async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  };
}

test("login solves the proof-of-work challenge carried by the login form", async () => {
  const f = await fixture();
  try {
    const identity = await f.adapter.identity(900001);
    assert.equal(identity.name, "JoueurFixture");
    assert.equal(f.challenges(), 1);
    assert.equal(f.proofs(), 1);
    assert.equal(f.logins(), 1);
  } finally { await f.close(); }
});

test("login without a challenge in the form is unchanged", async () => {
  const f = await fixture({ loginExtra: "" });
  try {
    await f.adapter.identity(900001);
    assert.equal(f.challenges(), 0);
    assert.equal(f.proofs(), 0);
    assert.equal(f.logins(), 1);
  } finally { await f.close(); }
});

test("an unusable challenge blocks before any credential is posted", async () => {
  const cases: Record<string, FixtureOptions> = {
    "served as HTML": { challengeType: "text/html; charset=utf-8" },
    "redirected": { challengeStatus: 302 },
    "refused": { challengeStatus: 403 },
    "unsupported algorithm": { challenge: () => issue({ algorithm: "ARGON2ID" }) },
    "unsigned": { challenge: () => ({ parameters: issue().parameters }) },
    "excessive cost": { challenge: () => issue({ cost: 5_000_000 }) },
    "already expired": { challenge: () => issue({ expiresAt: Math.floor(Date.now() / 1000) - 1 }) },
    "not an object": { challenge: () => [issue()] },
    "another origin": { loginExtra: '<human-check challenge="https://example.org/verification/challenge" name="verification"></human-check>' },
    "address with a query": { loginExtra: '<human-check challenge="/verification/challenge?next=/login" name="verification"></human-check>' },
    "two challenges": { loginExtra: widget + widget },
    "field without a name": { loginExtra: '<human-check challenge="/verification/challenge"></human-check>' },
    "field shadowing the password": { loginExtra: '<human-check challenge="/verification/challenge" name="password"></human-check>' }
  };
  for (const [label, options] of Object.entries(cases)) {
    const f = await fixture(options);
    try {
      await assert.rejects(() => f.adapter.identity(900001), /waar_unavailable/, label);
      assert.equal(f.loginPosts(), 0, label);
      assert.ok(f.requested.every(url => url.startsWith(policy.origin + "/")), label);
    } finally { await f.close(); }
  }
});

test("the solver returns the smallest counter, for whole-byte and half-byte prefixes", async () => {
  for (const keyPrefix of ["00", "0", "abc"]) {
    const { parameters } = issue({ keyPrefix, cost: 5 });
    const raw = JSON.stringify({ parameters, signature: "synthetic-signature" });
    const solution = await solveWorkChallenge(parseWorkChallenge(raw));
    assert.equal(solution.derivedKey, derive(parameters, solution.counter));
    assert.ok(solution.derivedKey.startsWith(keyPrefix));
    for (let counter = 0; counter < solution.counter; counter++) assert.ok(!derive(parameters, counter).startsWith(keyPrefix));
    const payload = JSON.parse(Buffer.from(workProof(raw, solution), "base64").toString("utf8")) as { challenge: unknown; solution: unknown };
    assert.deepEqual(payload.challenge, { parameters, signature: "synthetic-signature" });
    assert.deepEqual(payload.solution, solution);
  }
});

test("the solver stops on its time budget and on cancellation", async () => {
  const challenge = parseWorkChallenge(JSON.stringify(issue({ keyPrefix: "ffff", cost: 1 })));
  await assert.rejects(() => solveWorkChallenge(challenge, undefined, 0), /waar_unavailable/);
  await assert.rejects(() => solveWorkChallenge(challenge, AbortSignal.abort()), /waar_unavailable/);
});

test("challenge parsing rejects out-of-contract parameters", () => {
  const rejected: Parameters[] = [
    { algorithm: "PBKDF2/SHA-512" }, { nonce: "zz" }, { nonce: "abc" }, { salt: "" }, { cost: 0 }, { cost: 1.5 }, { cost: "20" },
    { keyLength: 8 }, { keyLength: 4096 }, { keyPrefix: "" }, { keyPrefix: "00000" }, { keyPrefix: "0G" }, { keyPrefix: "AB" },
    { expiresAt: "soon" }, { expiresAt: Math.floor(Date.now() / 1000) + 2 }
  ];
  for (const overrides of rejected) {
    assert.throws(() => parseWorkChallenge(JSON.stringify(issue(overrides))), /waar_unavailable/, JSON.stringify(overrides));
  }
  assert.throws(() => parseWorkChallenge("not json"), /waar_unavailable/);
  assert.throws(() => parseWorkChallenge(JSON.stringify({ ...issue(), padding: "x".repeat(5000) })), /waar_unavailable/);
  const withoutExpiry = issue(); delete withoutExpiry.parameters.expiresAt;
  assert.equal(parseWorkChallenge(JSON.stringify(withoutExpiry)).cost, 20);
});
