import assert from "node:assert/strict";
import { createServer } from "node:http";
import { WaarWeb } from "./waar.ts";

export const testPolicy = { botId: 910099, pseudo: "TestBot", password: "synthetic-only",
  origin: "https://waar.me", deniedAlliances: [] as number[], excludedPlayers: [] as number[] };
const menu = '<div id="menu_joueur"><a href="/profil/910099">Bot</a></div>';
export async function membershipFixture() {
  let alliance: number | null = 910100;
  let failure = false, ambiguous = false, expired = false;
  let logins = 0, reads = 0, posts = 0;
  let hold: Promise<void> | null = null;
  const server = createServer(async (request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    if (request.url === "/") {
      response.setHeader("set-cookie", "prelogin=test; Secure; HttpOnly; Path=/");
      return response.end('<form method="post" action="/login"><input name="_csrf_token" value="fresh-test-csrf"></form>');
    }
    if (request.url === "/login") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      assert.equal(request.method, "POST");
      assert.match(request.headers.cookie ?? "", /prelogin=test/);
      assert.equal(form.get("_csrf_token"), "fresh-test-csrf");
      assert.equal(form.get("pseudo"), testPolicy.pseudo);
      assert.equal(form.get("password"), testPolicy.password);
      logins++; expired = false;
      response.setHeader("set-cookie", "session=test; Secure; HttpOnly; Path=/");
      return response.end(menu);
    }
    assert.match(request.headers.cookie ?? "", /session=test/);
    if (expired) return response.end('<form method="post" action="/login"></form>');
    if (request.method === "POST") posts++;
    if (request.url?.startsWith("/profil/")) reads++;
    if (failure) { response.statusCode = 503; return response.end("Unavailable"); }
    if (request.url?.startsWith("/profil/")) {
      const captured = alliance;
      if (hold) await hold;
      return response.end(menu + '<div id="contenu_connecte"><div class="col-12"><h2>Profil de TestPlayer</h2></div>' +
        '<div class="col-md-4"><table><tr><td>0</td></tr><tr><td>' +
        (ambiguous ? "Unknown" : captured === null ? "Sans Alliance" : '<a href="/alliance/' + captured + '">TestAlliance</a>') +
        '</td></tr></table></div></div>');
    }
    return response.end(menu);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const transport: typeof fetch = (url, options) => fetch("http://127.0.0.1:" + address.port + new URL(String(url)).pathname, options);
  const adapter = () => new WaarWeb({ origin: testPolicy.origin, pseudo: testPolicy.pseudo,
    password: testPolicy.password, accountId: testPolicy.botId }, transport);
  return {
    adapter, reads: () => reads, posts: () => posts, logins: () => logins,
    setAlliance: (value: number | null) => { alliance = value; },
    setFailure: (value: boolean) => { failure = value; },
    setAmbiguous: (value: boolean) => { ambiguous = value; },
    expire: () => { expired = true; },
    pause: () => {
      let release!: () => void;
      hold = new Promise<void>(resolve => { release = resolve; });
      return () => { hold = null; release(); };
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  };
}
