import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { QueryResultRow } from "pg";
import type { Database } from "./database.ts";
import { transaction } from "./database.ts";
import type { AppConfig } from "./config.ts";
import { resolveAdminActor } from "./admin.ts";
import { AppError, BadRequestError } from "./errors.ts";
import type { WaarWeb } from "./waar.ts";
import { markVerifiedPlayer } from "./request-identity.ts";

export function compareClientVersions(left: string, right: string): number | null {
  const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
  const a = pattern.exec(left), b = pattern.exec(right);
  if (!a || !b) return null;
  for (let index = 1; index <= 3; index++) {
    const x = Number(a[index]), y = Number(b[index]);
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return null;
    if (x !== y) return Math.sign(x-y);
  }
  if (!a[4] && !b[4]) return 0;
  if (!a[4]) return 1;
  if (!b[4]) return -1;
  const x = a[4].split("."), y = b[4].split(".");
  for (let index = 0; index < Math.max(x.length,y.length); index++) {
    if (x[index] === undefined) return -1;
    if (y[index] === undefined) return 1;
    const numericX = /^\d+$/.test(x[index]!);
    const numericY = /^\d+$/.test(y[index]!);
    if (numericX && /^0\d/.test(x[index]!)) return null;
    if (numericY && /^0\d/.test(y[index]!)) return null;
    if (numericX !== numericY) return numericX ? -1 : 1;
    if (numericX && numericY) {
      if(x[index]!.length>40 || y[index]!.length>40)return null;
      const bx = BigInt(x[index]!), by = BigInt(y[index]!);
      if (bx !== by) return bx < by ? -1 : 1;
    } else if (x[index] !== y[index]) return x[index]! < y[index]! ? -1 : 1;
  }
  return 0;
}

interface ClientRow extends QueryResultRow {
  player_id: string; player_name: string | null; client_version: string | null;
  version_at: Date | null; last_activity_at: Date; blocked: boolean; active_access: boolean;
  reminder_state: string | null; retry_after: Date | null; version_conflict:boolean;
}
function clientState(row: ClientRow, target?: AppConfig["operationsTarget"],transportAvailable=true) {
  const relation = row.client_version && target ? compareClientVersions(row.client_version,target.version) : null;
  const state = !target ? "target_unavailable" : row.version_conflict ? "verify" : !row.client_version ? "unknown" : relation === null ? "verify" : relation < 0 ? "outdated" : "current";
  const available = state === "outdated" && transportAvailable && !row.blocked && row.active_access && row.reminder_state!=="sending" &&
    (!row.retry_after || row.retry_after.getTime() <= Date.now());
  const reason = state !== "outdated" ? state : !transportAvailable ? "service_disabled" : row.blocked ? "blocked" : !row.active_access ? "no_active_access" :
    row.reminder_state==="sending" ? "sending" : !available ? "cooldown" : null;
  return { player_id:Number(row.player_id),player_name:row.player_name,client_version:row.client_version,
    version_at:row.version_at,last_activity_at:row.last_activity_at,target_version:target?.version ?? null,
    state,reminder_state:row.reminder_state,retry_after:row.retry_after,reminder_available:available,reason };
}
const CLIENTS = `select o.player_id::text,
  (select k.player_name from public.player_knowledge_v2 k where k.player_id=o.player_id and k.player_name is not null
   order by k.identity_confirmed_at desc nulls last limit 1) player_name,
  o.client_version,o.version_at,o.last_activity_at,o.created_at,o.version_conflict,coalesce(a.blocked,false) blocked,
  exists(select 1 from wai_internal.installation_players i
    join public.ingestion_credentials c using(token_hash)
    join public.ingestion_credential_scopes s using(token_hash)
    where i.player_id=o.player_id and s.source_player_id=o.player_id and c.active and s.active
    and not exists(select 1 from public.ingestion_credential_scopes other
      where other.token_hash=i.token_hash and other.source_player_id<>o.player_id)) active_access,
  r.state reminder_state,r.retry_after
  from wai_internal.client_observations o left join wai_internal.admin_player_access a using(player_id)
  left join lateral(select state,retry_after from wai_internal.update_reminders
    where player_id=o.player_id and target_version=$1 order by created_at desc limit 1) r on true`;

async function loadClient(database: Database, playerId: number, target?: AppConfig["operationsTarget"]) {
  const result = await database.query<ClientRow>(`${CLIENTS} where o.player_id=$2`,[target?.version ?? "",playerId]);
  return result.rows[0] ? clientState(result.rows[0],target) : null;
}

function requestId(raw: unknown): string {
  if (typeof raw !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw))
    throw new BadRequestError("request_id invalide");
  return raw.toLowerCase();
}
function playerId(raw: unknown): number {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new BadRequestError("player_id invalide");
  return id;
}
function reminderMessage(requestId: string, version: string, url: string): string {
  return `[WAI-UPDATE-${requestId}]\nUne mise à jour de WAI est recommandée : ${version}.\nInstallation : ${url}\nCe message ne contient aucun code d'activation.`;
}

export function registerOperationsRoutes(app: FastifyInstance, database: Database,
  target?: AppConfig["operationsTarget"], waar?: WaarWeb,intervalSeconds=5): void {
  const path = "/v1/modules/wai-admin/api/operations";
  const recover=`update wai_internal.update_reminders set state='uncertain',completed_at=clock_timestamp(),
    retry_after=clock_timestamp()+interval '24 hours',error_code='interrupted'
    where state='sending' and created_at<clock_timestamp()-interval '120 seconds'`;
  const recoverOnboarding=`update wai_internal.onboarding_journeys set uncertain_at=clock_timestamp(),
    updated_at=clock_timestamp() where evidence='unconfirmed' and first_sent_at is null
    and delivery_confirmed_at is null and uncertain_at is null and first_snapshot_at is null
    and updated_at<clock_timestamp()-interval '120 seconds'`;
  app.get(path,async(request,reply)=>{
    reply.header("cache-control","private, no-store");
    reply.header("vary","Authorization, Origin");
    const actor = await resolveAdminActor(database,request.headers.authorization,request);
    if (!actor) throw new AppError(403,"module_forbidden","module non autorisé");
    markVerifiedPlayer(request,actor.playerId);
    const query=request.query as Record<string,unknown>;
    const category=String(query.category??"updates"), search=String(query.q??"").trim();
    const period=String(query.period??"24h"), limit=Number(query.limit??25);
    if(!["updates","ghosts","errors"].includes(category) || search.length>80 ||
       !["24h","7d"].includes(period) || !Number.isSafeInteger(limit) || limit<1 || limit>50)
      throw new BadRequestError("Paramètres Operations invalides");
    let after=category==="errors"?-1:0;
    let asOf=(await database.query<{as_of:string}>(
      `select to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as as_of`)).rows[0]!.as_of;
    if(query.cursor!==undefined){
      if(typeof query.cursor!=="string" || query.cursor.length>300)throw new BadRequestError("Curseur invalide");
      try{
        const decoded=JSON.parse(Buffer.from(query.cursor,"base64url").toString("utf8")) as Record<string,unknown>;
        if(decoded.category!==category || decoded.search!==search || decoded.period!==period ||
          !Number.isSafeInteger(decoded.after) || Number(decoded.after)<(category==="errors"?-1:0) ||
          typeof decoded.asOf!=="string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(decoded.asOf) ||
          !Number.isFinite(Date.parse(decoded.asOf)))
          throw new Error("cursor");
        after=Number(decoded.after);asOf=decoded.asOf;
      }catch{throw new BadRequestError("Curseur invalide");}
    }
    const pattern=`%${search.replaceAll("\\","\\\\").replaceAll("%","\\%").replaceAll("_","\\_")}%`;
    let items:QueryResultRow[]=[],total=0,totalGroups=0,unattributedGroup=false,confirmedOutdated=0,ghostCount=0,nextAfter:number|null=null,sourceUnavailable=false,recoveryAvailable=true;
    try{await database.query(recover);}catch(error){
      recoveryAvailable=false;
      app.log.warn({error_type:error instanceof Error?error.constructor.name:"UnknownError"},"Operations reminder recovery unavailable");
    }
    try{await database.query(recoverOnboarding);}catch(error){
      app.log.warn({error_type:error instanceof Error?error.constructor.name:"UnknownError"},"Operations onboarding recovery unavailable");
    }
    try{
    if(category==="updates"){
      const base=`with clients as (${CLIENTS})`;
      const filter=`(coalesce(player_name,'') ilike $2 or player_id::text ilike $2)`;
      const count=await database.query<{total:string;outdated:string}>(`${base}
        select count(*)::text total,count(*) filter(where not version_conflict and wai_internal.version_compare(client_version,$1)<0)::text outdated
        from clients where ${filter} and created_at<=$3::timestamptz`,[target?.version??"",pattern,asOf]);
      total=Number(count.rows[0]?.total??0);totalGroups=total;confirmedOutdated=Number(count.rows[0]?.outdated??0);
      const page=await database.query<ClientRow>(`${base} select * from clients where ${filter}
        and created_at<=$3::timestamptz and player_id>$4 order by player_id limit $5`,[target?.version??"",pattern,asOf,after,limit+1]);
      if(page.rows.length>limit)nextAfter=Number(page.rows[limit-1]!.player_id);
      items=page.rows.slice(0,limit).map(row=>clientState(row,target,Boolean(waar)));
    }else if(category==="ghosts"){
      const base=`with journeys as (select j.player_id::text,j.created_at,j.origin,j.first_sent_at,j.last_sent_at,j.delivery_confirmed_at,j.uncertain_at,
         j.credential_at,j.first_snapshot_at,j.evidence,
         (select k.player_name from public.player_knowledge_v2 k where k.player_id=j.player_id and k.player_name is not null
          order by k.identity_confirmed_at desc nulls last limit 1) player_name
         from wai_internal.onboarding_journeys j where (j.evidence='confirmed' and j.first_snapshot_at is null)
           or (j.evidence='unconfirmed' and j.uncertain_at is not null))`;
      const filter=`(coalesce(player_name,'') ilike $1 or player_id::text ilike $1)`;
      const count=await database.query<{total:string;confirmed:string}>(`${base} select count(*)::text total,
        count(*) filter(where evidence='confirmed')::text confirmed from journeys where ${filter}
        and created_at<=$2::timestamptz`,[pattern,asOf]);
      total=Number(count.rows[0]?.total??0);totalGroups=total;ghostCount=Number(count.rows[0]?.confirmed??0);
      const page=await database.query(`${base} select * from journeys where ${filter}
        and created_at<=$2::timestamptz and player_id::bigint>$3 order by player_id::bigint limit $4`,[pattern,asOf,after,limit+1]);
      if(page.rows.length>limit)nextAfter=Number(page.rows[limit-1]!.player_id);
      items=page.rows.slice(0,limit).map(row=>({...row,player_id:Number(row.player_id),stage:row.credential_at?"first_snapshot_missing":"credential_missing"}));
    }else{
      const base=`with grouped as (select e.player_id::text,
        count(*) filter(where e.occurred_at >= $3::timestamptz-interval '24 hours')::bigint last_24h,
        count(*)::bigint last_7d,
        count(*) filter(where e.status_code between 400 and 499 and e.occurred_at>=$3::timestamptz-
          case when $2='24h' then interval '24 hours' else interval '7 days' end)::bigint errors_4xx,
        count(*) filter(where e.status_code between 500 and 599 and e.occurred_at>=$3::timestamptz-
          case when $2='24h' then interval '24 hours' else interval '7 days' end)::bigint errors_5xx,
        min(e.occurred_at) filter(where e.occurred_at>=$3::timestamptz-
          case when $2='24h' then interval '24 hours' else interval '7 days' end) first_at,
        max(e.occurred_at) filter(where e.occurred_at>=$3::timestamptz-
          case when $2='24h' then interval '24 hours' else interval '7 days' end) last_at
        from wai_internal.api_error_events e where e.occurred_at between $3::timestamptz-interval '7 days' and $3::timestamptz group by e.player_id)`;
      const filter=`(coalesce(player_id,'non attribuées') ilike $1) and
        (case when $2='24h' then last_24h else last_7d end)>0`;
      const count=await database.query<{total:string;groups:string;unattributed:boolean}>(`${base} select
        count(*) filter(where player_id is not null)::text total,count(*)::text groups,
        coalesce(bool_or(player_id is null),false) unattributed from grouped where ${filter}`,[pattern,period,asOf]);
      total=Number(count.rows[0]?.total??0);totalGroups=Number(count.rows[0]?.groups??0);
      unattributedGroup=Boolean(count.rows[0]?.unattributed);
      const page=await database.query(`${base} select g.*,
        (select jsonb_agg(to_jsonb(x)) from (select occurred_at,status_code,application_code,route,method,request_id
          from wai_internal.api_error_events d where d.player_id is not distinct from g.player_id::bigint
          and d.occurred_at between $3::timestamptz-case when $2='24h' then interval '24 hours' else interval '7 days' end and $3::timestamptz
          order by occurred_at desc limit 5) x) samples
        ,(select jsonb_build_object(
          'top',coalesce(jsonb_agg(jsonb_build_object('route',y.route,'status_code',y.status_code,
            'application_code',y.application_code,'hits',y.hits)) filter(where y.rn<=20),'[]'::jsonb),
          'other_count',coalesce(sum(y.hits) filter(where y.rn>20),0))
          from (select d.route,d.status_code,d.application_code,count(*)::bigint hits,
            row_number() over(order by count(*) desc,d.route,d.status_code,d.application_code) rn
            from wai_internal.api_error_events d where d.player_id is not distinct from g.player_id::bigint
            and d.occurred_at between $3::timestamptz-case when $2='24h' then interval '24 hours' else interval '7 days' end and $3::timestamptz
            group by d.route,d.status_code,d.application_code) y) distribution
        from grouped g where ${filter} and coalesce(g.player_id::bigint,0)>$4
          order by coalesce(g.player_id::bigint,0) limit $5`,[pattern,period,asOf,after,limit+1]);
      if(page.rows.length>limit)nextAfter=Number(page.rows[limit-1]!.player_id??0);
      items=page.rows.slice(0,limit).map(row=>({...row,player_id:row.player_id===null?null:Number(row.player_id),
        last_24h:Number(row.last_24h),last_7d:Number(row.last_7d),
        errors_4xx:Number(row.errors_4xx),errors_5xx:Number(row.errors_5xx)}));
    }
    }catch(error){
      sourceUnavailable=true;
      app.log.warn({category,error_type:error instanceof Error?error.constructor.name:"UnknownError"},"Operations source unavailable");
    }
    let coverageRow:{started_at:Date;last_gap_started_at:Date|null;last_gap_closed_at:Date|null}|undefined,coverageAvailable=true;
    try{coverageRow=(await database.query<{started_at:Date;last_gap_started_at:Date|null;last_gap_closed_at:Date|null}>(
      "select started_at,last_gap_started_at,last_gap_closed_at from wai_internal.operations_coverage where singleton")).rows[0];}
    catch{coverageAvailable=false;}
    const availability=(name:string)=>name===category
      ?{available:!sourceUnavailable&&(name!=="updates"||Boolean(target)),
        reason:sourceUnavailable?"source_unavailable":name==="updates"&&!target?"target_unavailable":null}
      :name==="updates"&&!target?{available:false,reason:"target_unavailable"}
        :{available:null,reason:"not_checked"};
    return {ok:true,schema_version:1,generated_at:new Date().toISOString(),target:target ?? null,category,period,
      total:sourceUnavailable?null:total,total_groups:sourceUnavailable?null:totalGroups,
      unattributed_group:sourceUnavailable?null:unattributedGroup,
      next_cursor:!sourceUnavailable&&nextAfter!==null?Buffer.from(JSON.stringify({category,search,period,after:nextAfter,asOf})).toString("base64url"):null,
      coverage:{started_at:coverageRow?.started_at ?? null,available:coverageAvailable,recovery_available:recoveryAvailable,
        last_error_gap:coverageRow?.last_gap_started_at?{started_at:coverageRow.last_gap_started_at,closed_at:coverageRow.last_gap_closed_at}:null,
        onboarding:"prospective",errors:"prospective",historical_challenges:"not_reconstructable"},
      availability:{updates:availability("updates"),ghosts:availability("ghosts"),errors:availability("errors")},
      items:sourceUnavailable?[]:items,confirmed_outdated:sourceUnavailable?null:confirmedOutdated,ghost_count:sourceUnavailable?null:ghostCount};
  });
  app.post("/v1/modules/wai-admin/api/operations-reminder",async(request,reply)=>{
    reply.header("cache-control","private, no-store");
    reply.header("vary","Authorization, Origin");
    const actorProof=await resolveAdminActor(database,request.headers.authorization,request);
    if(!actorProof)throw new AppError(403,"module_forbidden","module non autorisé");
    markVerifiedPlayer(request,actorProof.playerId);
    const body=request.body as {request_id?:unknown;player_id?:unknown;target_version?:unknown}|null;
    const id=requestId(body?.request_id), recipient=playerId(body?.player_id);
    const requestedVersion=body?.target_version;
    if(typeof requestedVersion!=="string" || requestedVersion.length<1 || requestedVersion.length>40)
      throw new BadRequestError("target_version invalide");
    const reserved=await transaction(database,async tx=>{
      await tx.query("select pg_advisory_xact_lock(74201959)");
      const actor=await resolveAdminActor(tx,request.headers.authorization,request);
      if(!actor || actor.playerId!==actorProof.playerId)throw new AppError(403,"module_forbidden","module non autorisé");
      const prior=await tx.query<{actor_player_id:string;player_id:string;target_version:string;state:string;retry_after:Date|null}>(
        "select actor_player_id::text,player_id::text,target_version,state,retry_after from wai_internal.update_reminders where request_id=$1",[id]);
      if(prior.rows[0]){
        if(Number(prior.rows[0].actor_player_id)!==actor.playerId || Number(prior.rows[0].player_id)!==recipient || prior.rows[0].target_version!==requestedVersion)
          throw new AppError(409,"idempotency_conflict","request_id déjà utilisé");
        return {existing:true,...prior.rows[0]};
      }
      if (!target || !waar) throw new AppError(503,"reminder_unavailable","Rappel indisponible");
      if(requestedVersion!==target.version)
        throw new AppError(409,"target_changed","Version recommandée modifiée ; rechargez Operations");
      await tx.query(recover);
      const client=await loadClient(tx,recipient,target);
      if(!client || client.state!=="outdated" || !client.reminder_available){
        if(client?.reason==="cooldown" || client?.reason==="sending"){
          reply.header("Retry-After",String(Math.max(1,Math.ceil((new Date(client.retry_after??Date.now()+120_000).getTime()-Date.now())/1000))));
          throw new AppError(429,"reminder_cooldown",`Rappel temporairement indisponible (${client.reminder_state??"sending"})`);
        }
        throw new AppError(409,"reminder_ineligible",client?.reason ?? "Destinataire non éligible");
      }
      await tx.query("insert into wai_internal.update_reminders(request_id,actor_player_id,player_id,target_version,state) values($1,$2,$3,$4,'sending')",
        [id,actor.playerId,recipient,target.version]);
      return {existing:false,state:"sending"};
    });
    if(reserved.existing)return {ok:true,request_id:id,state:reserved.state,retry_after:"retry_after" in reserved?reserved.retry_after:null};
    if(!target || !waar)throw new AppError(503,"reminder_unavailable","Rappel indisponible");
    let lease:string|null=null,postStarted=false,state="failed",errorCode:string|null=null;
    try {
      lease=randomBytes(16).toString("hex");
      const gate=await database.query<{ok:boolean}>("select wai_internal.waartools_reserve($1,$2) as ok",[lease,Math.max(5,intervalSeconds)]);
      if(!gate.rows[0]?.ok){lease=null;errorCode="waartools_busy";throw new Error(errorCode);}
      const signal=AbortSignal.timeout(60_000);
      const identity=await waar.identity(recipient,signal);
      postStarted=true;
      await waar.send(identity,reminderMessage(id,target.version,target.url),signal);
      state="sent";
    }catch{
      if(postStarted){state="uncertain";errorCode="delivery_unverified";}
      else errorCode ??= "recipient_unavailable";
    }finally{
      await database.query("update wai_internal.update_reminders set state=$2,completed_at=clock_timestamp(),retry_after=case when $2 in ('sent','uncertain') then clock_timestamp()+interval '24 hours' when $3='waartools_busy' then clock_timestamp()+interval '120 seconds' else null end,error_code=$3 where request_id=$1 and state='sending'",[id,state,errorCode]);
      if(lease)await database.query("select wai_internal.waartools_release($1)",[lease]);
    }
    if(errorCode==="waartools_busy"){
      reply.header("Retry-After","120");
      throw new AppError(429,"waartools_busy","Compte WaarTools occupé ; réessayez après le délai indiqué");
    }
    const result=await database.query<{state:string;retry_after:Date|null}>("select state,retry_after from wai_internal.update_reminders where request_id=$1",[id]);
    return {ok:true,request_id:id,state:result.rows[0]?.state ?? "uncertain",retry_after:result.rows[0]?.retry_after ?? null};
  });
}
