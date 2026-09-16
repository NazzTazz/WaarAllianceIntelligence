import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import type { FastifyInstance } from "fastify";
import type { QueryResultRow } from "pg";
import { extractBearerToken, hashBearerToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { AppError, BadRequestError, UnauthorizedError } from "./errors.ts";
import { validateRegistrationRequest } from "./registration.ts";
import { WaarWeb } from "./waar.ts";
import type { WaarIdentity } from "./waar.ts";

export interface ActivationConfig {
  botId: number; pseudo: string; password: string; origin: string;
  deniedAlliances: readonly number[]; excludedPlayers: readonly number[];
  limits?: Readonly<Record<string, number>>;
  trustedProxyIps?: readonly string[];
}
function ids(raw: string | undefined): number[] {
  if (!raw?.trim()) return [];
  const result = raw.split(",").map(v => Number(v.trim()));
  if (result.some(v => !Number.isSafeInteger(v) || v <= 0)) throw new Error("Invalid activation ID list");
  return result;
}
export function activationConfig(env: NodeJS.ProcessEnv): ActivationConfig | undefined {
  if (env.WAI_ACTIVATION_ENABLED === undefined || env.WAI_ACTIVATION_ENABLED === "0") return undefined;
  if (env.WAI_ACTIVATION_ENABLED !== "1") throw new Error("WAI_ACTIVATION_ENABLED must be 0 or 1");
  function secret(name: string): string {
    if (env[name] || !env[name + "_FILE"]) throw new Error(name + "_FILE is required (file secrets only)");
    try { const value = readFileSync(env[name + "_FILE"]!, "utf8").trim(); if (value) return value; } catch { /* generic error only */ }
    throw new Error(name + "_FILE cannot be read");
  }
  const botId = ids(env.WAI_WAARTOOLS_PLAYER_ID);
  if (botId.length !== 1) throw new Error("WAI_WAARTOOLS_PLAYER_ID required");
  const limits: Record<string,number> = {};
  const trustedProxyIps = env.WAI_ACTIVATION_TRUST_PROXY_IPS?.split(',').map(value=>value.trim()).filter(Boolean) ?? [];
  if (trustedProxyIps.some(value=>!isIP(value))) throw new Error('Explicit proxy IP addresses required');
  for (const [name,fallback] of Object.entries({ player_minute:1,player_hour:5,ip_hour:10,candidate_hour:5,global_hour:60 })) {
    const raw = env['WAI_ACTIVATION_LIMIT_'+name.toUpperCase()];
    const value = raw === undefined ? fallback : Number(raw);
    if (!Number.isSafeInteger(value) || value<1 || value>10000) throw new Error('Invalid activation rate limit');
    limits[name]=value;
  }
  return { botId: botId[0]!, pseudo: secret("WAI_WAARTOOLS_PSEUDO"), password: secret("WAI_WAARTOOLS_PASSWORD"), origin: "https://waar.me", deniedAlliances: ids(env.WAI_ACTIVATION_DENIED_ALLIANCES), excludedPlayers: ids(env.WAI_ACTIVATION_EXCLUDED_PLAYERS),limits,trustedProxyIps };
}
export function admitted(config: ActivationConfig, identity: WaarIdentity): boolean {
  return !config.excludedPlayers.includes(identity.playerId) && identity.playerId !== config.botId && (identity.allianceId === null || !config.deniedAlliances.includes(identity.allianceId));
}
export function assertActivationAdmission(config: ActivationConfig, identity: WaarIdentity): void {
  if (config.excludedPlayers.includes(identity.playerId) || identity.playerId === config.botId) {
    throw new AppError(403, 'activation_account_blocked', 'Ce compte est bloqué pour WAI. Contactez l’administrateur.');
  }
  if (identity.allianceId !== null && config.deniedAlliances.includes(identity.allianceId)) {
    throw new AppError(403, 'activation_alliance_denied', 'Votre alliance n’est pas autorisée à utiliser WAI.');
  }
}
function key(identity: WaarIdentity): string { return identity.allianceId === null ? `solo:${identity.playerId}` : `id:${identity.allianceId}`; }
export function activationMessage(id: string, code: string, expires: string): string {
  return `[WAI-ACTIVATION-V1]\nChallenge: ${id}\nCode: ${code}\nExpiration: ${expires}\nIgnorez ce message si vous n'avez pas demandé l'activation de WAI.`;
}
interface Challenge extends QueryResultRow { id: string; token_hash: string; player_id: string; alliance_key: string | null; state: string; code_hash: string; expires_at: Date; attempts: number }

export function registerActivationRoutes(app: FastifyInstance, database: Database, config?: ActivationConfig, adapter?: WaarWeb, synchronizing = false, intervalSeconds = 1): void {
  const waar = config ? adapter ?? new WaarWeb({ origin: config.origin, pseudo: config.pseudo, password: config.password, accountId: config.botId }) : undefined;
  function enabled(): ActivationConfig { if (!config || !waar) throw new AppError(503,"activation_disabled","Activation automatique indisponible. Utilisez l’accès manuel."); return config; }
  function tokenHash(header: string | undefined): string {
    const token = extractBearerToken(header);
    if (!token || !/^[0-9a-f]{64}$/.test(token)) throw new UnauthorizedError();
    return hashBearerToken(token);
  }
  const refused = () => new AppError(403,"activation_refused","Activation refusée. Contactez l’administrateur.");
  async function reserveWaar(): Promise<string | null> {
    if (!synchronizing) return null;
    const lease = randomBytes(16).toString("hex");
    const result = await database.query<{ ok: boolean }>("select wai_internal.waartools_reserve($1,$2) as ok", [lease, intervalSeconds]);
    if (!result.rows[0]?.ok) throw new AppError(503, "membership_pending", "Configuration");
    return lease;
  }
  async function releaseWaar(lease: string | null): Promise<void> {
    if (lease) await database.query("select wai_internal.waartools_release($1)", [lease]);
  }
  app.post("/v1/activation/request", async (request, reply) => {
    const policy = enabled();
    const hash = tokenHash(request.headers.authorization);
    let body;
    try { body = validateRegistrationRequest(request.body); } catch { throw new BadRequestError("Identité invalide"); }
    const id = randomBytes(16).toString("hex"), code = randomBytes(16).toString("hex");
    const reservation = await database.query<{ result: { id?: string; state?: string; expires_at?: string; created?: boolean; limited?: boolean; refused?: boolean } }>(
      "select wai_internal.activation_begin($1,$2,$3,$4,$5,$6) as result", [id,hash,body.playerId,hashBearerToken(code),hashBearerToken(request.ip),policy.limits??{}]);
    const result = reservation.rows[0]!.result;
    if (result.limited) { reply.header("Retry-After","60"); throw new AppError(429,"activation_limited","Réessayez plus tard"); }
    if (result.refused || !result.id || !result.expires_at) throw refused();
    if (result.created) {
      let lease: string | null = null;
      try {
        lease = await reserveWaar();
        const signal = AbortSignal.timeout(60_000);
        const identity = await waar!.identity(body.playerId, signal);
        assertActivationAdmission(policy,identity);
        if (identity.allianceId !== body.allianceId) throw refused();
        if (!synchronizing) {
          const old = await database.query("select 1 from public.ingestion_credential_scopes s join public.ingestion_credentials c using(token_hash) where s.source_player_id=$1 and s.active and c.active and s.alliance_key<>$2",[body.playerId,key(identity)]);
          if (old.rowCount) throw refused();
        }
        const reserved = await database.query("update wai_internal.activation_challenges set state='sending',alliance_key=$2 where id=$1 and state='pending' and expires_at>now() returning id",[id,key(identity)]);
        if (reserved.rowCount !== 1) throw refused();
        try {
          await waar!.send(identity,activationMessage(id,code,new Date(result.expires_at).toISOString()), signal);
          await database.query("update wai_internal.activation_challenges set state='sent' where id=$1 and state='sending'",[id]);
          result.state = "sent";
        } catch {
          // No plaintext code persisted: after a crash/timeout we wait for proof or expiry.
          await database.query("update wai_internal.activation_challenges set state='uncertain' where id=$1 and state='sending'",[id]);
          result.state = "uncertain";
        }
      } catch (error) {
        await database.query("update wai_internal.activation_challenges set state='failed' where id=$1 and state='pending'",[id]);
        if (error instanceof AppError) throw error;
        throw new AppError(503,"waar_unavailable","Waar indisponible. Utilisez l’accès manuel.");
      } finally {
        await releaseWaar(lease);
      }
    }
    return { ok:true, challenge_id:result.id, expires_at:result.expires_at, state:result.state, bot_player_id:policy.botId, retry_after:10 };
  });
  app.post("/v1/activation/confirm", async (request, reply) => {
    const policy = enabled(), hash = tokenHash(request.headers.authorization);
    const body = request.body as { challenge_id?: unknown; code?: unknown } | null;
    if (!body || typeof body.challenge_id !== "string" || !/^[0-9a-f]{32}$/.test(body.challenge_id) || typeof body.code !== "string" || !/^[0-9a-f]{32}$/.test(body.code)) throw new BadRequestError("Preuve invalide");
    const gate = await database.query<{ allowed: boolean }>("select wai_internal.activation_confirm_limit($1,$2) as allowed",[hash,hashBearerToken(request.ip)]);
    if (!gate.rows[0]?.allowed) { reply.header("Retry-After","60"); throw new AppError(429,"activation_limited","Réessayez plus tard"); }
    const rows = await database.query<Challenge>("select * from wai_internal.activation_challenges where id=$1 and token_hash=$2",[body.challenge_id,hash]);
    const row = rows.rows[0];
    if (!row) throw refused();
    const codeHash = hashBearerToken(body.code);
    if (row.code_hash !== codeHash) {
      await database.query("select wai_internal.activation_confirm($1,$2,$3,$4)",[row.id,hash,codeHash,row.alliance_key]);
      throw refused();
    }
    if (row.state !== "consumed" && (row.expires_at.getTime() <= Date.now() || row.attempts >= 5 || !["sent","uncertain","sending"].includes(row.state))) throw refused();
    const lease = await reserveWaar();
    try {
      const signal = AbortSignal.timeout(60_000);
      let identity;
      try { identity = await waar!.identity(Number(row.player_id), signal); } catch { throw new AppError(503,"waar_unavailable","Waar indisponible. Réessayez plus tard."); }
      assertActivationAdmission(policy,identity);
      if (key(identity) !== row.alliance_key) throw refused();
      if (row.state !== 'consumed') {
        try { await waar!.verifyDelivery(identity,activationMessage(row.id,body.code,row.expires_at.toISOString()), signal); }
        catch { throw new AppError(503,'delivery_unverified','Destinataire du MP non vérifié. Réessayez ou contactez l’administrateur.'); }
      }
      const confirmed = await database.query<{ ok:boolean }>("select wai_internal.activation_confirm($1,$2,$3,$4) as ok",[row.id,hash,codeHash,key(identity)]);
      if (!confirmed.rows[0]?.ok) throw refused();
      return { ok:true, source_player_id:identity.playerId, alliance_id:identity.allianceId, alliance_key:key(identity) };
    } finally {
      await releaseWaar(lease);
    }
  });
}
