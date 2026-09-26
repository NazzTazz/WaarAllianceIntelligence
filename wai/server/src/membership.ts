import { randomBytes } from "node:crypto";
import type { QueryResultRow } from "pg";
import type { ActivationConfig } from "./activation.ts";
import { assertAdmission } from "./admin-policy.ts";
import { requireCredentialScope, resolveCredentialToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { transaction } from "./database.ts";
import { AppError, ForbiddenScopeError } from "./errors.ts";
import type { WaarWeb } from "./waar.ts";

export interface MembershipConfig {
  readonly policy: ActivationConfig;
  readonly ttlSeconds: number;
  readonly intervalSeconds: number;
}
export function membershipConfig(env: NodeJS.ProcessEnv, policy?: ActivationConfig): MembershipConfig | undefined {
  const enabled = env.WAI_MEMBERSHIP_ENABLED ?? (policy ? "1" : "0");
  if (enabled === "0") return undefined;
  if (enabled !== "1" || !policy) throw new Error("Membership requires WaarTools configuration");
  function seconds(name: string, fallback: number, max: number): number {
    const value = env[name] === undefined ? fallback : Number(env[name]);
    if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new Error("Invalid membership cadence");
    return value;
  }
  return { policy, ttlSeconds: seconds("WAI_MEMBERSHIP_TTL_SECONDS", 900, 900),
    intervalSeconds: seconds("WAI_MEMBERSHIP_INTERVAL_SECONDS", 1, 60) };
}
export interface MembershipProof extends QueryResultRow {
  alliance_key: string;
  revision: string;
  verified_at: Date;
  invalidated: boolean;
}
function pending(): AppError {
  return new AppError(503, "membership_pending", "Configuration");
}
export class Membership {
  private readonly database: Database;
  private readonly config: MembershipConfig;
  private readonly waar: WaarWeb;
  private readonly log: (category: string) => void;
  constructor(database: Database, config: MembershipConfig, waar: WaarWeb, log: (category: string) => void) {
    this.database = database; this.config = config; this.waar = waar; this.log = log;
  }

  async refresh(tokenHash: string, playerId: number, declared: string | null): Promise<void> {
    const policy = this.config.policy;
    await assertAdmission(this.database, policy.botId, { playerId, allianceId: null });
    const lease = randomBytes(16).toString("hex");
    const reserved = await this.database.query<{ result: { state: string } }>(
      "select wai_internal.membership_begin($1,$2,$3,$4,$5,$6) as result",
      [tokenHash, playerId, declared, lease, this.config.ttlSeconds, this.config.intervalSeconds]);
    const state = reserved.rows[0]?.result.state;
    if (state === "forbidden") throw new ForbiddenScopeError();
    if (state === "ready") return;
    if (state !== "reserved") throw pending();
    let key: string | null = null;
    try {
      const identity = await this.waar.identity(playerId, AbortSignal.timeout(60_000));
      if (identity.playerId !== playerId) throw new Error("identity_mismatch");
      key = identity.allianceId === null ? `solo:${playerId}` : `id:${identity.allianceId}`;
    } catch {
      this.log("membership_verification_failed");
    }
    const completed = await this.database.query<{ ok: boolean }>(
      "select wai_internal.membership_finish($1,$2,$3) as ok", [playerId, lease, key]);
    if (!completed.rows[0]?.ok) await this.database.query("select wai_internal.waartools_release($1)", [lease]);
    if (!completed.rows[0]?.ok || key === null) throw pending();
  }

  // Authorization and data queries share a transaction and the player lock used
  // by transitions. Revocation waits for this short transaction. No Waar I/O.
  async run<T>(authorization: string | undefined, playerId: number, declared: string | null,
    operation: (database: Database, proof: MembershipProof) => Promise<T>,onIdentity?: (playerId:number)=>void): Promise<T> {
    const tokenHash = await resolveCredentialToken(this.database, authorization);
    const identity = await this.database.query<{ player_id: string | null }>(
      "select wai_internal.membership_identity($1)::text as player_id", [tokenHash]);
    const proven=Number(identity.rows[0]?.player_id);
    if(Number.isSafeInteger(proven)&&proven>0)onIdentity?.(proven);
    if (Number(identity.rows[0]?.player_id) !== playerId) throw new ForbiddenScopeError();
    await this.refresh(tokenHash, playerId, declared);
    return await transaction(this.database, async database => {
      await database.query("select wai_internal.membership_lock($1,$2)", [tokenHash, playerId]);
      await resolveCredentialToken(database, authorization);
      const individual = await database.query<{ player_id: string | null }>(
        "select wai_internal.membership_identity($1)::text as player_id", [tokenHash]);
      if (Number(individual.rows[0]?.player_id) !== playerId) throw new ForbiddenScopeError();
      const result = await database.query<MembershipProof>(
        `select alliance_key,revision::text,verified_at,invalidated from wai_internal.membership_proofs
         where player_id=$1`, [playerId]);
      const proof = result.rows[0];
      if (!proof || proof.invalidated || proof.verified_at.getTime() + this.config.ttlSeconds * 1000 <= Date.now()) throw pending();
      await assertAdmission(database, this.config.policy.botId, {
        playerId, allianceId: proof.alliance_key.startsWith("id:") ? Number(proof.alliance_key.slice(3)) : null
      });
      await requireCredentialScope(database, tokenHash, playerId, proof.alliance_key);
      return await operation(database, proof);
    });
  }
}

export function requireCurrentContext(proof: MembershipProof, declared: string): void {
  if (proof.alliance_key !== declared) throw new AppError(409, "membership_context_changed", "Configuration");
}
