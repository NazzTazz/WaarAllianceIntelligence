import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { QueryResultRow } from "pg";
import { resolveCredentialToken } from "./auth.ts";
import type { Database } from "./database.ts";
import { transaction } from "./database.ts";
import { AppError, BadRequestError } from "./errors.ts";
import { adminOverview, adminPlayerActivity } from "./admin-analytics.ts";
import { markVerifiedPlayer } from "./request-identity.ts";

export type AdministrativeRole = "administrator" | "maintainer";
export interface AdminActor { playerId: number; role: AdministrativeRole }
interface ActorRow extends QueryResultRow { player_id: string | null; role: AdministrativeRole | null; blocked: boolean }

export async function resolveAdminActor(database: Database, authorization: string | undefined, request?:FastifyRequest): Promise<AdminActor | null> {
  const tokenHash = await resolveCredentialToken(database, authorization);
  const result = await database.query<ActorRow>(
    `with identity as (select wai_internal.membership_identity($1) as player_id)
     select i.player_id::text,r.role,coalesce(a.blocked,false) as blocked
       from identity i
       left join wai_internal.admin_roles r using(player_id)
       left join wai_internal.admin_player_access a on a.player_id=r.player_id`, [tokenHash]);
  const row = result.rows[0];
  if(request && row?.player_id && Number.isSafeInteger(Number(row.player_id)))markVerifiedPlayer(request,Number(row.player_id));
  if (!row?.player_id || !row.role || row.blocked) return null;
  return { playerId: Number(row.player_id), role: row.role };
}

function forbidden(): AppError { return new AppError(403, "module_forbidden", "module non autorisé"); }
function maintainerOnly(): AppError { return new AppError(403, "admin_role_required", "opération réservée au mainteneur"); }
function noStore(reply: { header(name: string, value: string): unknown }): void {
  reply.header("cache-control", "private, no-store"); reply.header("vary", "Authorization, Origin");
}
function integer(value: unknown, name: string, min = 1): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min) throw new BadRequestError(`${name} invalide`);
  return parsed;
}
function boolean(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") throw new BadRequestError(`${name} invalide`);
  return value;
}
function text(value: unknown, name: string, nullable = false): string | null {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string" || value.length < 1 || value.length > 2000) throw new BadRequestError(`${name} invalide`);
  return value;
}
function requestId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new BadRequestError("request_id invalide");
  }
  return value.toLowerCase();
}
function authorization(request: FastifyRequest): string | undefined { return request.headers.authorization; }

async function commonState(database: Database, actor: AdminActor) {
  const counts = await database.query<{ blocked_players: string; denied_alliances: string; responsibles: string }>(
    `select (select count(*) from wai_internal.admin_player_access where blocked) as blocked_players,
            (select count(*) from wai_internal.admin_alliance_access where blocked) as denied_alliances,
            (select count(*) from wai_internal.admin_roles where role is not null) as responsibles`);
  const messages = await database.query<{ key: string; body: string; version: string }>(
    "select key,body,version::text from wai_internal.admin_messages order by key");
  const defaults = Object.fromEntries(messages.rows.map(row => [row.key, { body: row.body, version: row.version }]));
  return { ok: true, schema_version: 1, actor: { player_id: actor.playerId, role: actor.role },
    counts: { blocked_players: Number(counts.rows[0]?.blocked_players ?? 0),
      denied_alliances: Number(counts.rows[0]?.denied_alliances ?? 0),
      responsibles: Number(counts.rows[0]?.responsibles ?? 0) }, defaults };
}

async function sectionItems(database: Database, section: string, q: string, status: string, limit: number, offset: number) {
  const pattern = `%${q}%`;
  if (section === "players") return database.query(
    `with ids as (select player_id from wai_internal.installation_players union select player_id from wai_internal.admin_player_access union select player_id from wai_internal.admin_roles),
      people as (select i.player_id,k.player_name,k.alliance_id,k.alliance_name,coalesce(a.blocked,false) blocked,a.message_override,
        coalesce(a.version,0)::text version,r.role from ids i
        left join lateral (select player_name,alliance_id,alliance_name from public.player_knowledge_v2 where player_id=i.player_id order by coalesce(identity_confirmed_at,alliance_confirmed_at) desc nulls last limit 1) k on true
        left join wai_internal.admin_player_access a using(player_id) left join wai_internal.admin_roles r using(player_id))
      select * from people where ($1='' or coalesce(player_name,'') ilike $2 or player_id::text like $2)
        and ($3='all' or ($3='blocked')=blocked) order by coalesce(player_name,''),player_id limit $4 offset $5`, [q,pattern,status,limit+1,offset]);
  if (section === "alliances") return database.query(
    `with ids as (select distinct alliance_id from public.player_knowledge_v2 where alliance_id is not null union select alliance_id from wai_internal.admin_alliance_access),
      alliances as (select i.alliance_id,(select alliance_name from public.player_knowledge_v2 where alliance_id=i.alliance_id and alliance_name is not null order by alliance_confirmed_at desc nulls last limit 1) alliance_name,
        coalesce(a.blocked,false) blocked,a.message_override,coalesce(a.version,0)::text version from ids i left join wai_internal.admin_alliance_access a using(alliance_id))
      select * from alliances where ($1='' or coalesce(alliance_name,'') ilike $2 or alliance_id::text like $2)
        and ($3='all' or ($3='blocked')=blocked) order by coalesce(alliance_name,''),alliance_id limit $4 offset $5`, [q,pattern,status,limit+1,offset]);
  if (section === "roles") return database.query(
    `with ids as (select distinct player_id from wai_internal.installation_players),
      people as (select i.player_id,r.role,coalesce(r.version,0)::text version,coalesce(a.blocked,false) blocked,
       (select player_name from public.player_knowledge_v2 where player_id=i.player_id and player_name is not null order by identity_confirmed_at desc nulls last limit 1) player_name
       from ids i left join wai_internal.admin_roles r using(player_id) left join wai_internal.admin_player_access a using(player_id))
     select * from people where ($1='' or player_id::text like $2 or coalesce(player_name,'') ilike $2)
      order by player_id limit $3 offset $4`, [q,pattern,limit+1,offset]);
  if (section === "history") return database.query(
    `select id::text,request_id::text,actor_player_id,action,target_kind,target_id,before_value,after_value,created_at
       from wai_internal.admin_audit where ($1='' or actor_player_id::text like $2 or target_id like $2 or action ilike $2)
      order by created_at desc,id desc limit $3 offset $4`, [q,pattern,limit+1,offset]);
  if (section === "messages") return database.query("select key,body,version::text from wai_internal.admin_messages order by key");
  throw new BadRequestError("section invalide");
}

async function assertLastMaintainer(database: Database, targetId: number): Promise<void> {
  const others = await database.query(
    `select 1 from wai_internal.admin_roles r left join wai_internal.admin_player_access a using(player_id)
      where r.role='maintainer' and r.player_id<>$1 and not coalesce(a.blocked,false)
        and exists(select 1 from wai_internal.installation_players i
          join public.ingestion_credentials c using(token_hash)
          join public.ingestion_credential_scopes s using(token_hash)
          where i.player_id=r.player_id and s.source_player_id=r.player_id and c.active and s.active
            and not exists(select 1 from public.ingestion_credential_scopes other
              where other.token_hash=i.token_hash and other.source_player_id<>r.player_id))
      limit 1`, [targetId]);
  if (!others.rowCount) throw new AppError(409, "last_maintainer", "le dernier mainteneur utilisable est protégé");
}

async function mutate(database: Database, actor: AdminActor, raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new BadRequestError("mutation invalide");
  const body = raw as Record<string, unknown>;
  const id = requestId(body.request_id), action = body.action;
  if (!["player_access","alliance_access","default_message","role"].includes(String(action))) throw new BadRequestError("action invalide");
  const fingerprint = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  const prior = await database.query<{ actor_player_id: string; fingerprint: string; response: unknown }>(
    "select actor_player_id::text,fingerprint,response from wai_internal.admin_mutation_requests where request_id=$1", [id]);
  if (prior.rows[0]) {
    if (Number(prior.rows[0].actor_player_id) !== actor.playerId || prior.rows[0].fingerprint !== fingerprint) {
      throw new AppError(409, "idempotency_conflict", "request_id déjà utilisé");
    }
    return prior.rows[0].response;
  }
  const expected = integer(body.expected_version, "expected_version", 0);
  let targetKind = "", targetId = "", before: Record<string, unknown> | null = null, after: Record<string, unknown> = {};
  if (action === "player_access") {
    const target = integer(body.target_id,"target_id"), blocked = boolean(body.blocked,"blocked"), message = text(body.message,"message",true);
    const role = await database.query<{ role: AdministrativeRole | null }>("select role from wai_internal.admin_roles where player_id=$1",[target]);
    if (role.rows[0]?.role && actor.role !== "maintainer") throw maintainerOnly();
    const current = await database.query<{ blocked: boolean; message_override: string | null; version: string }>("select blocked,message_override,version::text from wai_internal.admin_player_access where player_id=$1 for update",[target]);
    before = current.rows[0] ?? null; if (Number(current.rows[0]?.version ?? 0)!==expected) throw new AppError(409,"version_conflict","version modifiée");
    if (blocked && role.rows[0]?.role === "maintainer") await assertLastMaintainer(database,target);
    const changed = await database.query<{ player_id:string;blocked:boolean;message_override:string|null;version:string }>(
      `insert into wai_internal.admin_player_access(player_id,blocked,message_override,updated_by) values($1,$2,$3,$4)
       on conflict(player_id) do update set blocked=excluded.blocked,message_override=excluded.message_override,version=admin_player_access.version+1,updated_at=clock_timestamp(),updated_by=excluded.updated_by
       returning player_id::text,blocked,message_override,version::text`,[target,blocked,blocked?message:null,actor.playerId]);
    after=changed.rows[0]!; targetKind="player"; targetId=String(target);
  } else if (action === "alliance_access") {
    const target=integer(body.target_id,"target_id"),blocked=boolean(body.blocked,"blocked"),message=text(body.message,"message",true);
    const current=await database.query<{blocked:boolean;message_override:string|null;version:string}>("select blocked,message_override,version::text from wai_internal.admin_alliance_access where alliance_id=$1 for update",[target]);
    before=current.rows[0]??null;if(Number(current.rows[0]?.version??0)!==expected)throw new AppError(409,"version_conflict","version modifiée");
    const changed=await database.query<{alliance_id:string;blocked:boolean;message_override:string|null;version:string}>(
      `insert into wai_internal.admin_alliance_access(alliance_id,blocked,message_override,updated_by) values($1,$2,$3,$4)
       on conflict(alliance_id) do update set blocked=excluded.blocked,message_override=excluded.message_override,version=admin_alliance_access.version+1,updated_at=clock_timestamp(),updated_by=excluded.updated_by
       returning alliance_id::text,blocked,message_override,version::text`,[target,blocked,blocked?message:null,actor.playerId]);
    after=changed.rows[0]!;targetKind="alliance";targetId=String(target);
  } else if (action === "default_message") {
    const key=body.key;if(!["account_blocked","alliance_denied"].includes(String(key)))throw new BadRequestError("key invalide");
    const value=text(body.body,"body")!;const current=await database.query<{body:string;version:string}>("select body,version::text from wai_internal.admin_messages where key=$1 for update",[key]);
    before=current.rows[0]??null;if(Number(current.rows[0]?.version??0)!==expected)throw new AppError(409,"version_conflict","version modifiée");
    const changed=await database.query<{key:string;body:string;version:string}>("update wai_internal.admin_messages set body=$2,version=version+1,updated_at=clock_timestamp(),updated_by=$3 where key=$1 returning key,body,version::text",[key,value,actor.playerId]);
    after=changed.rows[0]!;targetKind="message";targetId=String(key);
  } else {
    if(actor.role!=="maintainer")throw maintainerOnly();const target=integer(body.target_id,"target_id");
    const role=body.role;if(role!==null&&!['administrator','maintainer'].includes(String(role)))throw new BadRequestError("role invalide");
    const known=await database.query(
      `select 1 from wai_internal.installation_players i
        join public.ingestion_credentials c using(token_hash)
        join public.ingestion_credential_scopes s using(token_hash)
       where i.player_id=$1 and s.source_player_id=$1 and c.active and s.active
         and not exists(select 1 from public.ingestion_credential_scopes other
           where other.token_hash=i.token_hash and other.source_player_id<>$1)
       limit 1`,[target]);
    if(!known.rowCount)throw new BadRequestError("joueur non authentifié");
    const current=await database.query<{role:AdministrativeRole|null;version:string}>("select role,version::text from wai_internal.admin_roles where player_id=$1 for update",[target]);
    before=current.rows[0]??null;if(Number(current.rows[0]?.version??0)!==expected)throw new AppError(409,"version_conflict","version modifiée");
    if(current.rows[0]?.role==='maintainer'&&role!=='maintainer')await assertLastMaintainer(database,target);
    const changed=await database.query<{player_id:string;role:AdministrativeRole|null;version:string}>(
      `insert into wai_internal.admin_roles(player_id,role,updated_by) values($1,$2,$3)
       on conflict(player_id) do update set role=excluded.role,version=admin_roles.version+1,updated_at=clock_timestamp(),updated_by=excluded.updated_by
       returning player_id::text,role,version::text`,[target,role,actor.playerId]);
    after=changed.rows[0]!;targetKind="player";targetId=String(target);
  }
  const response={ok:true,result:after};
  await database.query("insert into wai_internal.admin_mutation_requests(request_id,actor_player_id,fingerprint,response) values($1,$2,$3,$4)",[id,actor.playerId,fingerprint,response]);
  await database.query("insert into wai_internal.admin_audit(request_id,actor_player_id,action,target_kind,target_id,before_value,after_value) values($1,$2,$3,$4,$5,$6,$7)",[id,actor.playerId,action,targetKind,targetId,before,after]);
  return response;
}

export function registerAdminRoutes(app: FastifyInstance, database: Database, ipCaptureEnabled = false): void {
  app.get<{Params:{id:string};Querystring:{player_id?:string;days?:string}}>("/v1/modules/:id/api/analytics",async(request,reply)=>{
    noStore(reply);if(request.params.id!=="wai-admin")throw forbidden();
    const actor=await resolveAdminActor(database,authorization(request),request);if(!actor)throw forbidden();markVerifiedPlayer(request,actor.playerId);
    const playerId=request.query.player_id===undefined?null:integer(request.query.player_id,"player_id");
    const days=request.query.days===undefined?30:Number(request.query.days);
    if(days!==7&&days!==30&&days!==90)throw new BadRequestError("days invalide");
    return {ok:true,schema_version:1,generated_at:new Date().toISOString(),ip_capture_enabled:ipCaptureEnabled,
      ...(playerId===null?{scope:"global",...await adminOverview(database,days)}
        :{scope:"player",...await adminPlayerActivity(database,playerId,days)})};
  });
  app.get<{Params:{id:string};Querystring:{section?:string;q?:string;status?:string;cursor?:string;limit?:string}}>("/v1/modules/:id/api/state",async(request,reply)=>{
    noStore(reply);if(request.params.id!=="wai-admin")throw forbidden();const actor=await resolveAdminActor(database,authorization(request),request);if(!actor)throw forbidden();markVerifiedPlayer(request,actor.playerId);
    const section=String(request.query.section??"");const q=String(request.query.q??"");if(q.length>80)throw new BadRequestError("q invalide");
    const status=String(request.query.status??"all");if(!["all","blocked","allowed"].includes(status))throw new BadRequestError("status invalide");
    const limit=request.query.limit===undefined?25:integer(request.query.limit,"limit");if(limit>50)throw new BadRequestError("limit invalide");
    const offset=request.query.cursor===undefined?0:integer(request.query.cursor,"cursor",0);const rows=await sectionItems(database,section,q,status,limit,offset);
    const items=rows.rows.slice(0,limit);return {...await commonState(database,actor),section,items,next_cursor:rows.rows.length>limit?String(offset+limit):null};
  });
  app.post<{Params:{id:string}}>("/v1/modules/:id/api/mutate",async(request,reply)=>{
    noStore(reply);if(request.params.id!=="wai-admin")throw forbidden();return transaction(database,async tx=>{
      await tx.query("select pg_advisory_xact_lock(74201958)");
      const actor=await resolveAdminActor(tx,authorization(request),request);if(!actor)throw forbidden();markVerifiedPlayer(request,actor.playerId);return mutate(tx,actor,request.body);
    });
  });
}
