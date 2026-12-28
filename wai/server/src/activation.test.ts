import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { JSDOM } from "jsdom";
import { Pool } from "pg";
import { assertAdmission } from "./admin-policy.ts";
import { activationConfig } from "./activation.ts";
import { hashBearerToken } from "./auth.ts";
import { buildApp } from "./app.ts";
import { parseConfig } from "./config.ts";
import type { Database } from "./database.ts";
import { WaarWeb, parseProfile, deliveryReceipt } from "./waar.ts";

const policy = { botId:900099,pseudo:"BotFixture",password:"fixture-password",origin:"https://waar.me" };
const menu = '<div id="menu_joueur"><a href="/profil/900099">Avatar</a></div>';
function receipt(message: string, participant = 'JoueurFixture'): string {
  return '<div class="dm-conversation"><a class="dm-conversation-header"><span class="dm-participants">'+participant+'</span></a><div class="message"><div class="username"><a href="/profil/900099">BotFixture</a></div><div class="bubble"><p>'+message.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('\n','<br>')+'</p></div></div></div>';
}
test('delivery receipt binds exact participant, author and message in the same discussion',()=>{
  const identity={playerId:900001,name:'JoueurFixture',allianceId:900100};
  assert.equal(deliveryReceipt(receipt('proof'),identity,900099,'proof'),true);
  for (const html of [receipt('proof','Other'),receipt('proof','JoueurFixture, Other'),receipt('different'),receipt('proof').replace('/profil/900099','/profil/900098'),receipt('proof','Other')+receipt('different')]) {
    assert.equal(deliveryReceipt(html,identity,900099,'proof'),false);
  }
});
function profile(alliance: number | null = 900100): string {
  return menu + '<div id="contenu_connecte"><div class="col-12"><h2>Profil de JoueurFixture</h2></div><div class="col-md-4"><table><tr><td>0</td></tr><tr><td>' + (alliance === null ? "Sans Alliance" : `<a href="/alliance/${alliance}">Alliance Fixture</a>`) + '</td></tr></table></div></div>';
}
async function fixture(loginExtra = '') {
  const messages: string[] = [];
  let alliance: number | null = 900100;
  let logins = 0;
  let uncertain = false;
  let expired = false;
  let wrongAccount = false;
  let receiptParticipant = 'JoueurFixture';
  const server = createServer(async (request,response) => {
    response.setHeader("content-type","text/html; charset=utf-8");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const form = new URLSearchParams(Buffer.concat(chunks).toString());
    if (request.url === "/") {
      response.setHeader("set-cookie","prelogin=fixture; Secure; HttpOnly; Path=/");
      return response.end('<form action="/login" method="post"><input name="_csrf_token" value="csrf-fixture">'+loginExtra+'</form><form action="/register" method="post"><input name="ins_captcha" type="text"></form>');
    }
    if (request.url === "/login" && request.method === "POST") {
      assert.match(request.headers.cookie ?? "",/prelogin=fixture/);
      assert.equal(form.get("_csrf_token"),"csrf-fixture"); assert.equal(form.get("pseudo"),policy.pseudo); assert.equal(form.get("password"),policy.password);
      logins++; expired=false; response.setHeader("set-cookie","session=fixture; Secure; HttpOnly; Path=/"); return response.end(wrongAccount ? menu.replace('900099','900098') : menu);
    }
    if (request.url === "/player/messages") {
      return response.end('<div id="menu_joueur"><a href="/profil/900030">Avatar</a></div>' + messages.map(message=>'<div class="dm-conversation"><div class="message"><div class="username"><a href="/profil/900099">BotFixture</a></div><div class="bubble"><p>'+message.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('\n','<br>')+'</p></div></div></div>').join(''));
    }
    assert.match(request.headers.cookie ?? "",/session=fixture/);
    if (expired) return response.end('<form action="/login" method="post"><input name="_csrf_token" value="csrf-fixture"></form>');
    if (request.url?.startsWith("/profil/")) return response.end(profile(alliance));
    if (request.url === "/messages") return response.end(menu + '<form action="/messages/discussion"><input name="recipients"><textarea name="message-content"></textarea></form>'+messages.map(m=>receipt(m,receiptParticipant)).join(''));
    if (request.url === "/messages/discussion" && request.method === "POST") {
      assert.equal(form.get("recipients"),"JoueurFixture, "); messages.push(form.get("message-content")!);
      if (uncertain) { response.statusCode=500; return response.end('Uncertain delivery'); }
      return response.end(menu + '<div id="contenu_connecte">Votre message a été envoyé !</div>'+receipt(form.get('message-content')!,receiptParticipant));
    }
    response.statusCode=404; response.end();
  });
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const transport: typeof fetch = (input,init) => fetch(origin + new URL(String(input)).pathname,init);
  const adapter = new WaarWeb({ origin:policy.origin,pseudo:policy.pseudo,password:policy.password,accountId:policy.botId },transport);
  return { adapter,messages,origin,setReceiptParticipant:(value:string)=>{receiptParticipant=value;},setWrongAccount:()=>{wrongAccount=true;},loseSession:()=>{expired=true;},setUncertain:()=>{uncertain=true;},setAlliance:(value:number|null)=>{alliance=value;},logins:()=>logins,close:async()=>{server.closeAllConnections(); await new Promise<void>(resolve=>server.close(()=>resolve()));} };
}

test("activation defaults closed and membership requires explicit evidence",()=>{
  assert.equal(activationConfig({}),undefined);
  assert.throws(()=>activationConfig({WAI_ACTIVATION_ENABLED:"yes"}));
  assert.throws(()=>activationConfig({WAI_ACTIVATION_EXCLUDED_PLAYERS:"900001"}),/PostgreSQL/);
  assert.throws(()=>activationConfig({WAI_ACTIVATION_DENIED_ALLIANCES:"900100"}),/PostgreSQL/);
  assert.throws(()=>activationConfig({WAI_ACTIVATION_ENABLED:'1',WAI_WAARTOOLS_PLAYER_ID:'900099',WAI_ACTIVATION_TRUST_PROXY_IPS:'true'}),/proxy IP/);
  assert.throws(()=>parseProfile(menu,900001));
  assert.equal(parseProfile(profile(),900001).allianceId,900100);
  assert.equal(parseProfile(profile(null),900001).allianceId,null);
  const textProfile=profile().replace('<a href="/alliance/900100">Alliance Fixture</a>','Alliance Fixture');
  assert.throws(()=>parseProfile(textProfile,900001));
  assert.equal(parseProfile(textProfile,900001,'<a href="/alliance/voir/900100">Alliance Fixture</a>').allianceId,900100);
  assert.throws(()=>parseProfile(textProfile,900001,'<a href="/alliance/900100">Alliance Fixture</a><a href="/alliance/900101">Alliance Fixture</a>'));
});

test('kill switch stops activation before any DB or Waar access',async()=>{
  const app=await buildApp({config:parseConfig({DATABASE_URL:'postgresql://fixture@localhost/fixture',WAI_ALLOWED_ORIGIN:policy.origin}),database:{query:async()=>{throw new Error('No database access expected');},end:async()=>{}},logger:false});
  try {
    for(const path of ['request','confirm']) {
      const response=await app.inject({method:'POST',url:'/v1/activation/'+path,payload:{}});
      assert.equal(response.statusCode,503);assert.equal(response.json().error.code,'activation_disabled');
    }
    assert.equal((await app.inject({method:'GET',url:'/health'})).statusCode,200);
  } finally {await app.close();}
});

function admissionDatabase(values: Partial<{player_blocked:boolean;player_message:string|null;alliance_blocked:boolean;alliance_message:string|null}> = {}): Database {
  return {
    query: async () => ({
      rows:[{player_blocked:false,player_message:null,alliance_blocked:false,alliance_message:null,account_default:'Compte bloqué',alliance_default:'Alliance refusée',...values}],
      rowCount:1
    }),
    end:async()=>{}
  } as unknown as Database;
}

test('activation admission distinguishes blocked accounts and unauthorized alliances',async()=>{
  const identity = {playerId:900001,name:'Fixture',allianceId:900100};
  await assert.doesNotReject(assertAdmission(admissionDatabase(),policy.botId,identity));
  await assert.doesNotReject(assertAdmission(admissionDatabase({alliance_blocked:true}),policy.botId,{...identity,allianceId:null}));
  await assert.rejects(assertAdmission(admissionDatabase({player_blocked:true,player_message:'Refus joueur'}),policy.botId,identity),{code:'activation_account_blocked',statusCode:403,message:'Refus joueur'});
  await assert.rejects(assertAdmission(admissionDatabase(),policy.botId,{...identity,playerId:policy.botId}),{code:'activation_account_blocked',statusCode:403});
  await assert.rejects(assertAdmission(admissionDatabase({alliance_blocked:true,alliance_message:'Refus alliance'}),policy.botId,identity),{code:'activation_alliance_denied',statusCode:403,message:'Refus alliance'});
});

test('activation request returns the admission reason before sending any MP',async()=>{
  const f = await fixture();
  try {
    for (const [adminPolicy,code] of [
      [{player_blocked:true},'activation_account_blocked'],
      [{alliance_blocked:true},'activation_alliance_denied']
    ] as const) {
      const database = {
        query:async(sql:string)=>({rows:sql.includes('activation_begin')
          ?[{result:{id:'1'.repeat(32),created:true,expires_at:new Date(Date.now()+600000).toISOString()}}]
          :sql.includes('waartools_reserve')
            ?[{ok:true}]
          :sql.includes('admin_messages')
            ?[{player_blocked:false,player_message:null,alliance_blocked:false,alliance_message:null,account_default:'Compte bloqué',alliance_default:'Alliance refusée',...adminPolicy}]
            :[],rowCount:1}),
        end:async()=>{}
      } as unknown as Database;
      const app = await buildApp({config:parseConfig({DATABASE_URL:'postgresql://fixture@localhost/fixture',WAI_ALLOWED_ORIGIN:policy.origin}),database,activation:policy,waar:f.adapter,logger:false});
      try {
        const response = await app.inject({method:'POST',url:'/v1/activation/request',headers:{authorization:'Bearer '+'a'.repeat(64)},payload:{schema_version:1,source_player:{id:900001},source_alliance:{id:900100}}});
        assert.equal(response.statusCode,403,response.body);
        assert.equal(response.json().error.code,code);
        assert.equal(f.messages.length,0);
      } finally { await app.close(); }
    }
  } finally { await f.close(); }
});

test("real HTTP UI login ignores registration CAPTCHA and checks CSRF, cookie jar and exact recipient",async()=>{
  const f=await fixture();
  try {
    const [a,b]=await Promise.all([f.adapter.identity(900001),f.adapter.identity(900001)]);
    assert.deepEqual(a,b); assert.equal(f.logins(),1);
    await f.adapter.send(a,"synthetic activation message");
    assert.equal(f.messages.length,1);
    f.setAlliance(null); await assert.rejects(()=>f.adapter.send(a,"must not send")); assert.equal(f.messages.length,1);
    f.loseSession(); await f.adapter.identity(900001); assert.equal(f.logins(),2);
    f.loseSession(); f.setWrongAccount(); await assert.rejects(()=>f.adapter.identity(900001));
    await assert.rejects(()=>f.adapter.identity(900001)); assert.equal(f.logins(),3);
  } finally {await f.close();}
});

test('login CAPTCHA still blocks before posting credentials',async()=>{
  for (const captcha of ['<input name="login_captcha">','<iframe src="/captcha"></iframe>']) {
    const f = await fixture(captcha);
    try {
      await assert.rejects(()=>f.adapter.identity(900001),/waar_unavailable/);
      assert.equal(f.logins(),0);
      assert.equal(f.messages.length,0);
    } finally { await f.close(); }
  }
});

test('successful POST with another participant is rejected without replay',async()=>{
  const f=await fixture();
  try {
    f.setReceiptParticipant('Other');
    const identity=await f.adapter.identity(900001);
    await assert.rejects(()=>f.adapter.send(identity,'receipt regression'));
    assert.equal(f.messages.length,1);
    await assert.rejects(()=>f.adapter.verifyDelivery(identity,'receipt regression'));
    assert.equal(f.messages.length,1);
  } finally {await f.close();}
});

test("PostgreSQL proof grant is atomic, single use, idempotent and never revives revocation",{skip:!process.env.DATABASE_URL},async()=>{
  const cluster = new Pool({connectionString:process.env.DATABASE_URL});
  const name = `wai_activation_test_${process.pid}`;
  await cluster.query(`create database ${name}`);
  const adminUrl = new URL(process.env.DATABASE_URL!); adminUrl.pathname = '/' + name;
  const admin = new Pool({connectionString:adminUrl.toString()});
  for (const migration of ['0001_wai_v2_baseline.sql','0002_automatic_installation_registration.sql','0003_personal_report_scope_access.sql','0004_waartools_activation.sql','0005_verified_membership.sql','0006_administration.sql','0013_eras.sql']) {
    await admin.query(await readFile(new URL('../../postgres/migrations/'+migration,import.meta.url),'utf8'));
  }
  const role = `wai_activation_api_test_${process.pid}`;
  await admin.query(`create role ${role} login password 'wai_activation_test_only'`);
  await admin.query(`grant wai_app to ${role}`);
  const url=new URL(adminUrl); url.username=role;url.password="wai_activation_test_only";
  const pool=new Pool({connectionString:url.toString()});
  const f=await fixture();
  const app=await buildApp({config:parseConfig({DATABASE_URL:url.toString(),WAI_ALLOWED_ORIGIN:policy.origin}),database:pool,logger:false,activation:policy,waar:f.adapter});
  const token="c".repeat(64), hash=hashBearerToken(token);
  const call=(path:string,payload:object,bearer=token)=>app.inject({method:"POST",url:path,headers:{authorization:`Bearer ${bearer}`},payload});
  const request={schema_version:1,source_player:{id:900020},source_alliance:{id:900100}};
  try {
    const start=await call('/v1/activation/request',request); assert.equal(start.statusCode,200,start.body);
    const challenge=start.json(); assert.equal(challenge.state,"sent"); assert.equal(f.messages.length,1);
    assert.equal((await admin.query("select 1 from public.ingestion_credentials where token_hash=$1",[hash])).rowCount,0);
    const repeat=await call('/v1/activation/request',request); assert.equal(repeat.json().challenge_id,challenge.challenge_id); assert.equal(f.messages.length,1);
    assert.equal((await call('/v1/register',request)).statusCode,401);
    const code=f.messages[0]!.match(/Code: ([0-9a-f]{32})/)![1]!;
    const proof={challenge_id:challenge.challenge_id,code};
    assert.equal((await call('/v1/activation/confirm',proof,"d".repeat(64))).statusCode,403);
    const confirmed=await Promise.all([call('/v1/activation/confirm',proof),call('/v1/activation/confirm',proof)]);
    for(const result of confirmed) assert.equal(result.statusCode,200,result.body);
    assert.equal((await call('/v1/register',request)).statusCode,200);
    const ingest=await call('/v1/ingest',{...request,schema_version:2,events:[{event_id:"mine:activation",kind:"mine",observed_at:new Date(Date.now()-1000).toISOString(),data:{niveau:1,production_h:10}}]});
    assert.equal(ingest.statusCode,200,ingest.body);
    assert.equal((await call('/v1/status',request)).statusCode,200);
    const stored=await admin.query("select * from wai_internal.activation_challenges where token_hash=$1",[hash]);
    assert.equal(stored.rows[0].state,"consumed"); assert.equal(stored.rows[0].code_hash,hashBearerToken(code)); assert.ok(!JSON.stringify(stored.rows[0]).includes(code));
    await admin.query("update public.ingestion_credentials set active=false where token_hash=$1",[hash]);
    assert.equal((await call('/v1/activation/confirm',proof)).statusCode,403);
    assert.equal((await call('/v1/register',request)).statusCode,401);
    assert.equal((await call('/v1/ingest',{...request,schema_version:2,events:[]})).statusCode,401);
    await assert.rejects(()=>pool.query("select public.wai_register_credential($1,900020,900100)",[hash]));
    const issue=async(player:number,bearer:string)=>{
      const response=await call('/v1/activation/request',{...request,source_player:{id:player}},bearer);
      assert.equal(response.statusCode,200,response.body);
      return {challenge_id:response.json().challenge_id as string,code:f.messages.at(-1)!.match(/Code: ([0-9a-f]{32})/)![1]!};
    };
    const movedToken='5'.repeat(64), moved=await issue(900022,movedToken);
    f.setAlliance(900101);
    assert.equal((await call('/v1/activation/confirm',moved,movedToken)).statusCode,403);
    f.setAlliance(900100);
    assert.equal((await admin.query('select 1 from public.ingestion_credentials where token_hash=$1',[hashBearerToken(movedToken)])).rowCount,0);
    const badToken='6'.repeat(64), bad=await issue(900023,badToken);
    for(let i=0;i<5;i++) assert.equal((await call('/v1/activation/confirm',{...bad,code:'0'.repeat(32)},badToken)).statusCode,403);
    assert.equal((await call('/v1/activation/confirm',bad,badToken)).statusCode,403);
    assert.equal((await admin.query('select attempts from wai_internal.activation_challenges where id=$1',[bad.challenge_id])).rows[0].attempts,5);
    await admin.query('update wai_internal.activation_challenges set expires_at=now()-interval \'1 second\' where id=$1',[moved.challenge_id]);
    assert.equal((await call('/v1/activation/confirm',moved,movedToken)).statusCode,403);
    await admin.query('truncate wai_internal.activation_limits');
    const before=f.messages.length, concurrentToken='7'.repeat(64);
    const concurrent=await Promise.all([call('/v1/activation/request',{...request,source_player:{id:900024}},concurrentToken),call('/v1/activation/request',{...request,source_player:{id:900024}},concurrentToken)]);
    for(const response of concurrent) assert.equal(response.statusCode,200,response.body);
    assert.equal(concurrent[0]!.json().challenge_id,concurrent[1]!.json().challenge_id); assert.equal(f.messages.length,before+1);
    const limited=await call('/v1/activation/request',{...request,source_player:{id:900024}},'8'.repeat(64));
    assert.equal(limited.statusCode,429); assert.equal(f.messages.length,before+1);
    // Forced SQL failure must leave both the challenge and credential untouched.
    const rollbackProof={challenge_id:concurrent[0]!.json().challenge_id,code:f.messages.at(-1)!.match(/Code: ([0-9a-f]{32})/)![1]!};
    await admin.query("create function public.activation_fixture_reject() returns trigger language plpgsql as $$ begin raise exception 'fixture rollback'; end $$; create trigger activation_fixture_reject before insert on public.ingestion_credential_scopes for each row execute function public.activation_fixture_reject()");
    assert.equal((await call('/v1/activation/confirm',rollbackProof,concurrentToken)).statusCode,500);
    assert.equal((await admin.query('select 1 from public.ingestion_credentials where token_hash=$1',[hashBearerToken(concurrentToken)])).rowCount,0);
    assert.equal((await admin.query('select state from wai_internal.activation_challenges where id=$1',[rollbackProof.challenge_id])).rows[0].state,'sent');
    await admin.query('drop trigger activation_fixture_reject on public.ingestion_credential_scopes; drop function public.activation_fixture_reject()');
    // Execute the maintained client against actual MP HTML and the real API/PG.
    const dom = new JSDOM('<div id="menu_joueur"><a href="/profil/900030">Avatar</a></div>',{url:policy.origin+'/journal_de_bord',pretendToBeVisual:true});
    dom.window.HTMLDialogElement.prototype.showModal=function() {};
    const store = new Map<string,unknown>([['waar-alliance-intel:credential:v1',token]]);
    let reloads=0;
    const context = vm.createContext({
      crypto:webcrypto,URL,navigator:{locks:{request:async(_name:string,_options:unknown,callback:(lock:object)=>Promise<void>)=>callback({})}},
      document:dom.window.document,DOMParser:dom.window.DOMParser,location:{origin:policy.origin},
      window:{alert:(message:string)=>{throw new Error(message);},location:{reload:()=>reloads++},setTimeout:()=>{throw new Error('The MP proof was not found: '+dom.window.document.querySelector('dialog p')?.textContent);}},
      configuringAccess:false,accessPaused:false,AbortSignal,CLIENT_VERSION:'fixture',CREDENTIAL_KEY:'waar-alliance-intel:credential:v1',
      waiStatus:null,renderWaiPanel:()=>{},
      accountFrom:(doc:Document)=>({id:Number(doc.querySelector('#menu_joueur a')?.getAttribute('href')?.split('/').pop())}),
      accessAlliance:async()=>({id:900100}),
      registerInstallation:async(candidate:string)=>{
        const response=await call('/v1/register',{...request,source_player:{id:900030}},candidate);
        assert.equal(response.statusCode,200,response.body); return response.json();
      },
      fetch:async()=>{
        const response=await fetch(f.origin+'/player/messages');
        return {ok:response.ok,url:policy.origin+'/messages',text:()=>response.text()};
      },
      GM:{getValue:async(k:string,fallback:unknown)=>store.get(k)??fallback,setValue:async(k:string,v:unknown)=>{store.set(k,v);},deleteValue:async(k:string)=>{store.delete(k);},
        xmlHttpRequest:async(options:{url:string;data:string;headers:{Authorization:string};onload:(r:object)=>void})=>{
          const response=await app.inject({method:'POST',url:new URL(options.url).pathname,headers:{authorization:options.headers.Authorization},payload:JSON.parse(options.data) as object});
          options.onload({status:response.statusCode,responseText:response.body});
        }}
    });
    const client=await readFile(new URL('../../src/runtime/activation.js',import.meta.url),'utf8');
    vm.runInContext(client+'\nglobalThis.run = () => activateWai({automatic:true});',context);
    await (context.run as ()=>Promise<void>)();
    assert.equal(reloads,1);
    const activated=store.get('waar-alliance-intel:credential:v1:900030');assert.equal(typeof activated,'string');assert.notEqual(activated,token);
    assert.equal(store.get('waar-alliance-intel:credential:v1'),token);
    assert.equal(store.has('waar-alliance-intel:activation:v1:900030'),false);
    assert.equal((await call('/v1/register',{...request,source_player:{id:900030}},activated as string)).statusCode,200);
    dom.window.close();
    f.setUncertain();
    const uncertainToken='9'.repeat(64), uncertainProof=await issue(900025,uncertainToken);
    const retry=await call('/v1/activation/request',{...request,source_player:{id:900025}},uncertainToken);
    assert.equal(retry.json().state,'uncertain'); const count=f.messages.length;
    f.setReceiptParticipant('Other');
    assert.equal((await call('/v1/activation/confirm',uncertainProof,uncertainToken)).statusCode,503);
    assert.equal((await admin.query('select 1 from public.ingestion_credentials where token_hash=$1',[hashBearerToken(uncertainToken)])).rowCount,0);
    f.setReceiptParticipant('JoueurFixture');
    assert.equal((await call('/v1/activation/confirm',uncertainProof,uncertainToken)).statusCode,200);
    assert.equal(f.messages.length,count);
    await admin.query('truncate wai_internal.activation_limits');
    f.setAlliance(null);
    const soloToken='e'.repeat(64);
    const soloRequest={schema_version:1,source_player:{id:900040},source_alliance:{id:null},client:{version:'3.0.0-rc.23'}};
    const soloStart=await call('/v1/activation/request',soloRequest,soloToken);
    assert.equal(soloStart.statusCode,200,soloStart.body);
    assert.equal((await call('/v1/register',soloRequest,soloToken)).statusCode,401);
    const soloProof={challenge_id:soloStart.json().challenge_id,code:f.messages.at(-1)!.match(/Code: ([0-9a-f]{32})/)![1]!};
    assert.equal((await call('/v1/activation/confirm',soloProof,soloToken)).statusCode,200);
    const scopes=await admin.query('select alliance_key from public.ingestion_credential_scopes where token_hash=$1',[hashBearerToken(soloToken)]);
    assert.deepEqual(scopes.rows,[{alliance_key:'solo:900040'}]);
    const soloStatus=await call('/v1/status',soloRequest,soloToken);
    assert.equal(soloStatus.statusCode,200,soloStatus.body);
    assert.equal(soloStatus.json().connection.serverVersion,'5');
    // A new MP-confirmed installation must coexist with old scopes until the
    // membership worker replaces every active installation atomically.
    const syncPool = new Pool({ connectionString: url.toString() });
    const syncApp = await buildApp({ config: parseConfig({ DATABASE_URL: url.toString(), WAI_ALLOWED_ORIGIN: policy.origin }),
      database: syncPool, activation: policy, membership: { policy, ttlSeconds: 900, intervalSeconds: 1 }, waar: f.adapter, logger: false });
    try {
      await admin.query('truncate wai_internal.activation_limits');
      f.setAlliance(900101);
      const oldInstallation = '3'.repeat(64), newInstallation = '4'.repeat(64);
      await admin.query('insert into public.ingestion_credentials(token_hash) values($1)', [hashBearerToken(oldInstallation)]);
      await admin.query("insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values($1,900041,'id:900100')", [hashBearerToken(oldInstallation)]);
      const movedRequest = { schema_version: 1, source_player: { id: 900041 }, source_alliance: { id: 900101 } };
      const syncCall = (path: string, payload: object, bearer = newInstallation) => syncApp.inject({ method: 'POST', url: '/v1/' + path,
        headers: { authorization: 'Bearer ' + bearer }, payload });
      const available = () => admin.query('update wai_internal.membership_worker set next_at=null');
      await available();
      const heldLease = 'f'.repeat(32);
      assert.equal((await admin.query('select wai_internal.waartools_reserve($1,1) as ok', [heldLease])).rows[0].ok, true);
      const messageCount = f.messages.length;
      const blocked = await syncCall('activation/request', { ...movedRequest, source_player: { id: 900042 } }, '1'.repeat(64));
      assert.equal(blocked.statusCode, 503, blocked.body);
      assert.equal(blocked.json().error.code, 'membership_pending');
      assert.equal(f.messages.length, messageCount, 'activation respects the shared WaarTools budget');
      await admin.query('select wai_internal.waartools_release($1)', [heldLease]);
      await available();
      const started = await syncCall('activation/request', movedRequest);
      assert.equal(started.statusCode, 200, started.body);
      const newProof = { challenge_id: started.json().challenge_id, code: f.messages.at(-1)!.match(/Code: ([0-9a-f]{32})/)![1]! };
      await available();
      // Maintained activation AND storage client, real API/PG and shared quota.
      // Do not clear the quota between confirm and register: that is precisely
      // the production regression this flow must exercise.
      const syncDom = new JSDOM('<div id="menu_joueur"><a href="/profil/900041">Fixture</a></div>', { url: policy.origin, pretendToBeVisual: true });
      syncDom.window.HTMLDialogElement.prototype.showModal = function() {};
      const syncStore = new Map<string, unknown>([
        ['credential', oldInstallation],
        ['waar-alliance-intel:activation:v1:900041', { candidate: newInstallation, challenge: started.json() }]
      ]);
      const responses: [string, number][] = [];
      let syncReloads = 0, waits = 0;
      const syncContext = vm.createContext({
        crypto: webcrypto, URL, AbortSignal, DOMParser: syncDom.window.DOMParser,
        document: syncDom.window.document, location: { origin: policy.origin },
        navigator: { locks: { request: async (_key: string, _options: unknown, callback: (lock: object) => Promise<void>) => callback({}) } },
        accountFrom: (doc: Document = syncDom.window.document) => ({ id: Number(doc.querySelector('#menu_joueur a')?.getAttribute('href')?.split('/').pop()) }),
        fetchDocument: async () => ({}), allianceFrom: () => ({ id: 900101 }),
        CREDENTIAL_KEY: 'credential', CLIENT_VERSION: 'fixture', REGISTER_API_URL: 'https://api.waar-tools.fr/v1/register',
        waiStatus: null, renderWaiPanel: () => {},
        window: { alert: () => assert.fail('No alert during membership finalization'), location: { reload: () => syncReloads++ },
          setTimeout: (callback: () => void, ms: number) => { assert.equal(ms, 30000); waits++; return setTimeout(callback, 1100); } },
        fetch: async () => ({ ok: true, url: policy.origin + '/messages', text: async () => syncDom.window.document.body.innerHTML + receipt(f.messages.at(-1)!) }),
        GM: {
          getValue: async (k: string, fallback: unknown) => syncStore.get(k) ?? fallback,
          setValue: async (k: string, value: unknown) => { syncStore.set(k, structuredClone(value)); },
          deleteValue: async (k: string) => { syncStore.delete(k); },
          xmlHttpRequest: async (options: { url: string; data: string; headers: { Authorization: string }; onload: (r: object) => void }) => {
            const path = new URL(options.url).pathname;
            const response = await syncApp.inject({ method: 'POST', url: path, headers: { authorization: options.headers.Authorization }, payload: JSON.parse(options.data) as object });
            responses.push([path, response.statusCode]);
            options.onload({ status: response.statusCode, responseText: response.body });
          }
        }
      });
      try {
        const storageClient = await readFile(new URL('../../src/runtime/storage-client.js', import.meta.url), 'utf8');
        vm.runInContext(storageClient + client + '\nglobalThis.run = () => activateWai();', syncContext);
        await (syncContext.run as () => Promise<void>)();
        assert.deepEqual(responses, [['/v1/activation/confirm', 200], ['/v1/register', 503], ['/v1/register', 200]]);
        assert.equal(waits, 1); assert.equal(syncReloads, 1);
        assert.equal(syncStore.get('credential:900041'), newInstallation);
        assert.equal(syncStore.get('credential'), oldInstallation);
        assert.equal(syncStore.has('waar-alliance-intel:activation:v1:900041'), false);
        assert.equal(f.messages.length, messageCount + 1);
      } finally { syncDom.window.close(); }
      const synchronized = await syncCall('register', movedRequest);
      assert.equal(synchronized.statusCode, 200, synchronized.body);
      assert.equal(synchronized.json().alliance_key, 'id:900101');
      const synchronizedScopes = await admin.query('select alliance_key from public.ingestion_credential_scopes where source_player_id=900041 and active');
      assert.deepEqual(synchronizedScopes.rows, [{ alliance_key: 'id:900101' }, { alliance_key: 'id:900101' }]);
      assert.equal((await syncCall('register', movedRequest, oldInstallation)).statusCode, 200);
      await available();
      assert.equal((await syncCall('activation/confirm', newProof)).statusCode, 200, 'confirmation remains idempotent');
      assert.equal(f.messages.length, messageCount + 1, 'synchronization and confirmation send no additional MP');
    } finally { await syncApp.close(); }
  } finally {await app.close();await f.close();await admin.end(); await cluster.query(`drop database ${name}`); await cluster.query(`drop role ${role}`);await cluster.end();}
});
