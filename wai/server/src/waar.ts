import { pbkdf2Sync } from "node:crypto";
import { setImmediate as yieldToEventLoop } from "node:timers/promises";
import { load } from "cheerio";
import { CookieJar } from "tough-cookie";

export interface WaarIdentity { playerId: number; name: string; allianceId: number | null }
export interface WaarOptions { origin: string; pseudo: string; password: string; accountId: number }
export interface WorkChallenge { nonce: Buffer; salt: Buffer; cost: number; keyLength: number; keyPrefix: string }
export interface WorkSolution { counter: number; derivedKey: string; time: number }

function unavailable(): Error { return new Error("waar_unavailable"); }

const WORK_ALGORITHM = "PBKDF2/SHA-256";
const WORK_MAX_COST = 100_000;
const WORK_BUDGET_MS = 10_000;
const WORK_MAX_BYTES = 4096;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The login form may carry a signed proof-of-work challenge. Only one algorithm and bounded
// parameters are accepted; anything else fails closed instead of guessing.
export function parseWorkChallenge(raw: string, now: number = Date.now()): WorkChallenge {
  if (raw.length > WORK_MAX_BYTES) throw unavailable();
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw unavailable(); }
  if (!isRecord(parsed) || !isRecord(parsed.parameters) || typeof parsed.signature !== "string" || !parsed.signature) throw unavailable();
  const { algorithm, nonce, salt, cost, keyLength, keyPrefix, expiresAt } = parsed.parameters;
  const hex = (value: unknown): value is string => typeof value === "string" && /^(?:[0-9a-f]{2}){8,64}$/.test(value);
  if (algorithm !== WORK_ALGORITHM || !hex(nonce) || !hex(salt)) throw unavailable();
  if (typeof cost !== "number" || !Number.isSafeInteger(cost) || cost < 1 || cost > WORK_MAX_COST) throw unavailable();
  if (typeof keyLength !== "number" || !Number.isSafeInteger(keyLength) || keyLength < 16 || keyLength > 64) throw unavailable();
  if (typeof keyPrefix !== "string" || !/^[0-9a-f]{1,4}$/.test(keyPrefix)) throw unavailable();
  if (expiresAt !== undefined && (typeof expiresAt !== "number" || !Number.isFinite(expiresAt) || expiresAt * 1000 < now + 5_000)) throw unavailable();
  return { nonce: Buffer.from(nonce, "hex"), salt: Buffer.from(salt, "hex"), cost, keyLength, keyPrefix };
}

// Smallest counter whose derived key starts with the requested prefix. The work is bounded in
// time and yields to the event loop, so a costly challenge cannot stall the server.
export async function solveWorkChallenge(challenge: WorkChallenge, signal?: AbortSignal, budgetMs: number = WORK_BUDGET_MS): Promise<WorkSolution> {
  const started = performance.now();
  const password = Buffer.alloc(challenge.nonce.length + 4);
  challenge.nonce.copy(password);
  const wholeBytes = challenge.keyPrefix.length % 2 === 0 ? Buffer.from(challenge.keyPrefix, "hex") : null;
  for (let counter = 0; counter <= 0xffff_ffff; counter++) {
    if (counter % 32 === 0) {
      await yieldToEventLoop();
      if (signal?.aborted || performance.now() - started > budgetMs) throw unavailable();
    }
    password.writeUInt32BE(counter, challenge.nonce.length);
    const key = pbkdf2Sync(password, challenge.salt, challenge.cost, challenge.keyLength, "sha256");
    const found = wholeBytes ? key.subarray(0, wholeBytes.length).equals(wholeBytes) : key.toString("hex").startsWith(challenge.keyPrefix);
    if (found) return { counter, derivedKey: key.toString("hex"), time: Math.round(performance.now() - started) };
  }
  throw unavailable();
}

// The challenge is sent back verbatim: its signature covers the exact parameters received.
export function workProof(raw: string, solution: WorkSolution): string {
  return Buffer.from(`{"challenge":${raw.trim()},"solution":${JSON.stringify(solution)}}`, "utf8").toString("base64");
}

export function deliveryReceipt(html: string, identity: WaarIdentity, botId: number, message: string): boolean {
  const $ = load(html);
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  const matches = $('.dm-conversation').slice(0, 20).filter((_, thread) => {
    const participants = $(thread).find('.dm-conversation-header .dm-participants');
    if (participants.length !== 1 || participants.text().trim() !== identity.name) return false;
    return $(thread).find('.message').slice(-30).toArray().some(node => {
      const author = $(node).find('.username a');
      const bubble = $(node).find('.bubble');
      if (author.length !== 1 || author.attr('href') !== `/profil/${botId}` || bubble.length !== 1 || bubble.find('*').toArray().some(e => !['p','br'].includes(e.tagName))) return false;
      const copy = bubble.clone();
      copy.find('br').replaceWith('\n');
      copy.find('p').append('\n');
      return normalize(copy.text()) === normalize(message);
    });
  });
  return matches.length === 1;
}

// Only public UI contracts are parsed. Missing/ambiguous evidence fails closed.
export function parseProfile(html: string, playerId: number, rankingHtml?: string): WaarIdentity {
  const $ = load(html);
  const headings = $("#contenu_connecte > .col-12 h2");
  const title = headings.filter((_, e) => /^Profil de /.test($(e).text().trim()));
  const name = title.text().trim().replace(/^Profil de /, "");
  const cells = $("#contenu_connecte > .col-md-4 table tr").eq(1).find("td");
  const links = cells.find('a[href^="/alliance/"]');
  if (title.length !== 1 || !name || name.length > 100 || cells.length !== 1) throw unavailable();
  if (links.length === 1) {
    const match = links.attr("href")?.match(/^\/alliance\/(?:voir\/)?(\d+)$/);
    const id = Number(match?.[1]);
    if (Number.isSafeInteger(id) && id > 0) return { playerId, name, allianceId: id };
  }
  if (links.length === 0 && cells.text().trim() === "Sans Alliance") return { playerId, name, allianceId: null };
  if (links.length === 0 && rankingHtml) {
    const ranking = load(rankingHtml);
    const wanted = cells.text().replace(/\s+/g,' ').trim();
    const matching = ranking('a[href],[data-alliance-id]').filter((_,e)=>ranking(e).text().replace(/\s+/g,' ').trim() === wanted);
    const ids = new Set(matching.toArray().map(e=>{
      const node = ranking(e);
      return Number(node.attr('data-alliance-id') ?? node.attr('href')?.match(/^\/alliances?\/(?:voir\/)?(\d+)$/)?.[1]);
    }).filter(id=>Number.isSafeInteger(id)&&id>0));
    if (wanted && ids.size === 1) return {playerId,name,allianceId:[...ids][0]!};
  }
  throw unavailable();
}

export function accountId(html: string): number | null {
  const $ = load(html);
  const links = $('#menu_joueur a[href^="/profil/"]').filter((_, e) => /^\/profil\/\d+$/.test($(e).attr("href") ?? ""));
  const ids = new Set(links.toArray().map(e => Number($(e).attr("href")?.split("/").pop())));
  return ids.size === 1 ? [...ids][0] ?? null : null;
}

export class WaarWeb {
  private readonly options: WaarOptions;
  private readonly transport: typeof fetch;
  private jar = new CookieJar();
  private loginFlight: Promise<void> | null = null;
  private connected = false;
  private retryAt = 0;
  constructor(options: WaarOptions, transport: typeof fetch = fetch) {
    this.options = options;
    this.transport = transport;
    const url = new URL(options.origin);
    if (url.protocol !== "https:" || url.origin !== options.origin) throw unavailable();
  }

  private async http(path: string, form?: URLSearchParams, signal?: AbortSignal): Promise<string> {
    if (!/^\/(?:$|login$|journal_de_bord$|messages$|messages\/discussion$|profil\/\d+$|classement\/alliances$)/.test(path)) throw unavailable();
    let url = new URL(path, this.options.origin);
    let body = form;
    for (let redirects = 0; redirects < 5; redirects++) {
      const response = await this.transport(url, {
        method: body ? "POST" : "GET", redirect: "manual",
        signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]),
        headers: { cookie: await this.jar.getCookieString(url.href), ...(body ? { "content-type": "application/x-www-form-urlencoded", origin:this.options.origin, referer:this.options.origin+(path==='/login'?'/':'/messages') } : {}) },
        ...(body ? { body: body.toString() } : {})
      });
      for (const cookie of response.headers.getSetCookie()) await this.jar.setCookie(cookie, url.href);
      if ([301, 302, 303].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) throw unavailable();
        const next = new URL(location, url);
        if (path.startsWith('/profil/') && next.pathname.startsWith('/profil/') && next.pathname !== path) throw unavailable();
        if (next.origin !== this.options.origin || next.username || next.password || next.search || next.hash || !/^\/(?:login|journal_de_bord|messages|profil\/\d+|classement\/alliances)?$/.test(next.pathname)) throw unavailable();
        await response.body?.cancel();
        url = next; body = undefined; continue;
      }
      if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) { await response.body?.cancel(); throw unavailable(); }
      const chunks: Uint8Array[] = []; let size = 0;
      if (!response.body) throw unavailable();
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 2_000_000) throw unavailable();
        chunks.push(chunk);
      }
      return Buffer.concat(chunks).toString("utf8");
    }
    throw unavailable();
  }

  // The challenge address comes from the login form itself. It is read once, on the same origin,
  // before any credential is sent, and it must answer with a small JSON document.
  private async challenge(reference: string, signal?: AbortSignal): Promise<string> {
    let url: URL;
    try { url = new URL(reference, this.options.origin + "/"); } catch { throw unavailable(); }
    if (url.origin !== this.options.origin || url.username || url.password || url.search || url.hash) throw unavailable();
    if (!/^\/(?:[a-z0-9][a-z0-9_-]{0,40}\/){0,3}[a-z0-9][a-z0-9_-]{0,40}$/.test(url.pathname)) throw unavailable();
    const response = await this.transport(url, {
      method: "GET", redirect: "manual",
      signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]),
      headers: { accept: "application/json", cookie: await this.jar.getCookieString(url.href), referer: this.options.origin + "/" }
    });
    for (const cookie of response.headers.getSetCookie()) await this.jar.setCookie(cookie, url.href);
    if (response.status !== 200 || !response.headers.get("content-type")?.includes("application/json") || !response.body) { await response.body?.cancel(); throw unavailable(); }
    const chunks: Uint8Array[] = []; let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > WORK_MAX_BYTES) throw unavailable();
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  private async login(signal?: AbortSignal): Promise<void> {
    if (this.loginFlight) return this.loginFlight;
    if (Date.now() < this.retryAt) throw unavailable();
    this.loginFlight = (async () => {
      try {
        this.jar = new CookieJar();
        const $ = load(await this.http("/", undefined, signal));
        const form = $('form[action="/login"][method="post"]');
        const csrf = form.find('input[name="_csrf_token"]').attr("value");
        if (form.length !== 1 || !csrf || form.find('input[name*="captcha"], iframe[src*="captcha"]').length) throw unavailable();
        const fields = new URLSearchParams({ pseudo: this.options.pseudo, password: this.options.password, _csrf_token: csrf });
        const work = form.find("[challenge]");
        if (work.length > 1) throw unavailable();
        if (work.length === 1) {
          const name = work.attr("name") ?? "";
          if (!/^[a-z][a-z0-9_-]{0,40}$/.test(name) || fields.has(name)) throw unavailable();
          const raw = await this.challenge(work.attr("challenge") ?? "", signal);
          fields.set(name, workProof(raw, await solveWorkChallenge(parseWorkChallenge(raw), signal)));
        }
        const html = await this.http("/login", fields, signal);
        if (accountId(html) !== this.options.accountId) throw unavailable();
        this.connected = true;
      } catch { this.connected = false; this.retryAt = Date.now() + 60_000; throw unavailable(); }
    })();
    try { await this.loginFlight; } finally { this.loginFlight = null; }
  }

  private async page(path: string, signal?: AbortSignal): Promise<string> {
    if (!this.connected) await this.login(signal);
    const html = await this.http(path, undefined, signal);
    if (accountId(html) === this.options.accountId) return html;
    this.connected = false;
    await this.login(signal);
    const retried = await this.http(path, undefined, signal);
    if (accountId(retried) !== this.options.accountId) { this.connected = false; this.retryAt = Date.now() + 60_000; throw unavailable(); }
    return retried;
  }

  async identity(playerId: number, signal?: AbortSignal): Promise<WaarIdentity> {
    if (!Number.isSafeInteger(playerId) || playerId <= 0) throw unavailable();
    const html = await this.page(`/profil/${playerId}`, signal);
    try { return parseProfile(html,playerId); }
    catch { return parseProfile(html,playerId,await this.page('/classement/alliances', signal)); }
  }

  async send(identity: WaarIdentity, message: string, signal?: AbortSignal): Promise<void> {
    // Re-resolve immediately before selecting the exact pseudo: never fuzzy autocomplete.
    const current = await this.identity(identity.playerId, signal);
    if (current.name !== identity.name || current.allianceId !== identity.allianceId || /[,\r\n]/.test(current.name)) throw unavailable();
    const $ = load(await this.page("/messages", signal));
    const form = $('form[action="/messages/discussion"]');
    if (form.length !== 1 || form.find('input[name="recipients"]').length !== 1 || form.find('textarea[name="message-content"]').length !== 1) throw unavailable();
    const data = new URLSearchParams({ recipients: current.name + ", ", "message-content": message });
    form.find('input[type="hidden"][name]').each((_, e) => { data.set($(e).attr("name")!, $(e).attr("value") ?? ""); });
    // A POST is never replayed on timeout or session expiry.
    const html = await this.http("/messages/discussion", data, signal);
    if (accountId(html) !== this.options.accountId || !load(html)("#contenu_connecte").text().includes("Votre message a été envoyé !")) throw unavailable();
    if (!deliveryReceipt(html, identity, this.options.accountId, message)) throw unavailable();
    const recipient = await this.identity(identity.playerId, signal);
    if (recipient.name !== identity.name || recipient.allianceId !== identity.allianceId) throw unavailable();
  }

  async verifyDelivery(identity: WaarIdentity, message: string, signal?: AbortSignal): Promise<void> {
    const html = await this.page('/messages', signal);
    if (!deliveryReceipt(html, identity, this.options.accountId, message)) throw unavailable();
    const recipient = await this.identity(identity.playerId, signal);
    if (recipient.name !== identity.name || recipient.allianceId !== identity.allianceId) throw unavailable();
  }
}
