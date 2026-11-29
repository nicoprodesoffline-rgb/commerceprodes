// Cercle C, PR 3 : « Mes demandes ». Personnes, organismes et demandes entièrement inventés, sous example.invalid.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../../scripts/db/migrate.mjs';
const require=createRequire(import.meta.url);
const { createAccountService }=require('../../.accounts-build/lib/site-accounts/http.js');
const { resetAccountLimits }=require('../../.accounts-build/lib/site-ratelimit/accounts.js');
const { linkRequests }=require('../../.accounts-build/lib/site-accounts/requests.js');
const baseUrl=process.env.SITE_TEST_DATABASE_URL;
assert.ok(baseUrl && /^prodes_site_[a-z0-9_]*_test$/.test(new URL(baseUrl).pathname.slice(1)), 'base dédiée requise, terminée par _test');
const dbName=`prodes_site_accounts_requests_${process.pid}_${randomUUID().replaceAll('-', '').slice(0,12)}_test`;
const testUrl=new URL(baseUrl); testUrl.pathname=`/${dbName}`;
const adminUrl=new URL(testUrl.href); adminUrl.pathname='/postgres'; adminUrl.username='postgres'; adminUrl.password='';
const admin=new pg.Client({connectionString:adminUrl.href});
const env={SITE_ACCOUNTS_ENABLED:'1',SITE_ACCOUNT_REQUESTS_ENABLED:'1',SITE_ACCOUNTS_SECRET:'uniquement-factice-pour-tests-0123456789',SITE_PUBLIC_ORIGIN:'http://localhost:3377'};
let pool, service, created=false;
before(async()=>{await admin.connect(); await admin.query(`CREATE DATABASE "${dbName}" OWNER prodes_site`); created=true; pool=new pg.Pool({connectionString:testUrl.href,max:10}); await migrate(testUrl.href,()=>{}); service=createAccountService(pool,env);});
after(async()=>{if(pool) await pool.end(); if(created) await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`); await admin.end();});

const H='a'.repeat(64);
let seq=0;
/** Une demande d'essai, insérée comme le ferait le site (lignes dans la même transaction). */
async function request(kind,email,{ackedDaysAgo=null,pdf=false,organisation='Mairie fictive'}={}){
 seq++; const ref=`${kind==='order'?'O':'Q'}-essai-${seq}`; const number=`${kind==='order'?'CMD':'DEV'}-2026-${String(seq).padStart(6,'0')}`;
 const contact={organisation,name:`Personne ${seq}`,email,phone:null};
 const acked=ackedDaysAgo===null?null:new Date(Date.now()-ackedDaysAgo*86400000);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  if(kind==='order'){
   const o=await client.query(`INSERT INTO site_order (order_ref,idempotency_key,request_fingerprint,catalogue_sequence,contact,currency,total_amount,total_cents,status,access_token_sha256,created_at_utc,number,privacy_notice,amounts,acked_at,document_kind,document_pdf,document_sha256,document_deposited_at)
    VALUES ($1,$2,$3,1,$4,'EUR','20.00',2000,'RECEIVED',$3,'2026-11-02T10:00:00Z',$5,'v1',$6,$7,$8,$9,$10,$11) RETURNING id`,
    [ref,`idem-${ref}`,H,contact,number,{total_ht:'20.00',total_tva:'4.00',total_ttc:'24.00'},acked,pdf?'bon_de_commande':null,pdf?Buffer.from(`%PDF-1.4 ${ref}`):null,pdf?H:null,pdf?new Date():null]);
   await client.query(`INSERT INTO site_order_line (order_id,line_no,public_item_key,variant_axes,quantity,catalogue_sequence,rate_id,unit_amount,unit_cents,currency,tax_basis_or_status,offer_price_version_public,line_total,line_total_cents,item_label)
    VALUES ($1,1,'PI-012345678','{}',2,1,'rate-1','10.00',1000,'EUR','HT','v1','20.00',2000,'Article fictif')`,[o.rows[0].id]);
  } else {
   const q=await client.query(`INSERT INTO site_quote_request (quote_ref,idempotency_key,request_fingerprint,contact,status,access_token_sha256,created_at_utc,number,privacy_notice,amounts,acked_at,document_kind,document_pdf,document_sha256,document_deposited_at)
    VALUES ($1,$2,$3,$4,'RECEIVED',$3,'2026-11-01T10:00:00Z',$5,'v1',$6,$7,$8,$9,$10,$11) RETURNING id`,
    [ref,`idem-${ref}`,H,contact,number,{total_ht:'10.00',total_tva:'2.00',total_ttc:'12.00'},acked,pdf?'demande_de_devis':null,pdf?Buffer.from(`%PDF-1.4 ${ref}`):null,pdf?H:null,pdf?new Date():null]);
   await client.query(`INSERT INTO site_quote_line (quote_id,line_no,public_item_key,variant_axes,quantity,priced,item_label) VALUES ($1,1,'PI-012345678','{}',2,false,'Article fictif')`,[q.rows[0].id]);
  }
  await client.query('COMMIT');
 } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
 return {ref,number};
}

function jar(){return new Map();}
async function call(action,{method='POST',body={},cookies,svc=service}={}){
 const req=new Request(`${env.SITE_PUBLIC_ORIGIN}/api/compte/${action}`,{method,headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'application/json',cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join('; ')},...(method==='POST'?{body:JSON.stringify(body)}:{})});
 const r=await svc.handle(req);
 for(const c of r.headers.getSetCookie()){const pair=c.split(';')[0];const i=pair.indexOf('=');if(pair.slice(i+1))cookies.set(pair.slice(0,i),pair.slice(i+1));else cookies.delete(pair.slice(0,i));}
 const type=r.headers.get('content-type')??'';
 return {status:r.status,headers:r.headers,body:type.includes('json')?await r.json():Buffer.from(await r.arrayBuffer())};
}
const get=(action,cookies,svc)=>call(action,{method:'GET',cookies,svc});
async function confirmLink(email){const r=await pool.query("SELECT m.body FROM site_account_mail m JOIN site_account_user u ON u.id=m.user_id WHERE m.kind='confirm' AND u.email=$1 ORDER BY m.created_at DESC LIMIT 1",[email]);return /#token=([^\s]+)/.exec(r.rows[0].body)[1];}
const password='Une phrase fictive assez longue 123!';
async function register(email){resetAccountLimits();assert.equal((await call('register',{body:{name:'Personne fictive',email,password,phone:'0100000000',customerType:'collectivite'},cookies:jar()})).status,202);}
async function confirm(email){resetAccountLimits();assert.equal((await call('confirm',{body:{token:await confirmLink(email)},cookies:jar()})).status,200);}
async function login(email){resetAccountLimits();const cookies=jar();assert.equal((await call('login',{body:{email,password},cookies})).status,200);return cookies;}

test('« Mes demandes » : rattachement, cloisonnement, PDF, interrupteur et conservation',async t=>{
 const alice='alice@example.invalid', bruno='bruno@example.invalid';
 const before1=await request('quote_request',alice,{ackedDaysAgo:2,pdf:true});
 const bOrder=await request('order',bruno,{ackedDaysAgo:2,pdf:true});
 let aCookies, bCookies;

 await t.test('rattachement : une demande faite avant le compte arrive après la confirmation, jamais avant',async()=>{
   await register(alice);
   assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_request')).rows[0].n,0,'compte non confirmé : rien de rattaché');
   resetAccountLimits(); assert.equal((await call('login',{body:{email:alice,password},cookies:jar()})).status,401,'non confirmé : pas de connexion');
   await confirm(alice); aCookies=await login(alice);
   const list=await get('demandes',aCookies);
   assert.equal(list.status,200); assert.deepEqual(list.body.requests.map(r=>r.number),[before1.number]);
   const after1=await request('order',alice.toUpperCase(),{ackedDaysAgo:null});
   assert.deepEqual((await get('demandes',aCookies)).body.requests.map(r=>r.number).sort(),[before1.number,after1.number].sort(),'demande suivante, e-mail en majuscules : rattachée à la lecture suivante');
 });

 await t.test('deux personnes du même organisme ne lisent jamais la demande de l’autre, ni par l’adresse ni par le PDF',async()=>{
   await register(bruno); await confirm(bruno); bCookies=await login(bruno);
   assert.deepEqual((await get('demandes',bCookies)).body.requests.map(r=>r.number),[bOrder.number]);
   const foreign=await get(`demandes/${bOrder.ref}`,aCookies), unknown=await get('demandes/Q-inconnue-1',aCookies);
   assert.equal(foreign.status,404); assert.deepEqual(foreign.body,unknown.body,'demande d’autrui = demande inconnue');
   const foreignPdf=await get(`demandes/${bOrder.ref}/document`,aCookies), unknownPdf=await get('demandes/Q-inconnue-1/document',aCookies);
   assert.equal(foreignPdf.status,404); assert.deepEqual(foreignPdf.body,unknownPdf.body);
   assert.equal((await get(`demandes/${before1.ref}`,bCookies)).status,404);
   assert.equal((await pool.query("SELECT user_id FROM site_account_request WHERE request_ref=$1",[bOrder.ref])).rows.length,1,'une demande, un seul compte');
   // Le PDF d'un devis d'autrui, comme celui d'une commande : la même réponse qu'un PDF inconnu ; sa propriétaire le lit.
   const foreignQuotePdf=await get(`demandes/${before1.ref}/document`,bCookies), unknownForBruno=await get('demandes/Q-inconnue-2/document',bCookies);
   assert.equal(foreignQuotePdf.status,404); assert.deepEqual(foreignQuotePdf.body,unknownForBruno.body,'PDF du devis d’autrui = PDF inconnu');
   const ownQuotePdf=await get(`demandes/${before1.ref}/document`,aCookies);
   assert.equal(ownQuotePdf.status,200); assert.equal(ownQuotePdf.body.toString(),`%PDF-1.4 ${before1.ref}`);
 });

 await t.test('une demande déjà rattachée n’est jamais reprise par un second compte',async()=>{
   const ids=Object.fromEntries((await pool.query('SELECT email,id FROM site_account_user WHERE email = ANY($1)',[[alice,bruno]])).rows.map(r=>[r.email,r.id]));
   // Un appel qui passe une autre adresse : l'e-mail se relit dans le compte, l'adresse de l'appelant ne compte pas.
   const fresh=await request('quote_request',alice,{ackedDaysAgo:2});
   await linkRequests(pool,ids[bruno],alice);
   assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_request WHERE request_ref=$1',[fresh.ref])).rows[0].n,0,'rien rattaché à Bruno avec l’e-mail d’Alice');
   assert.ok((await get('demandes',aCookies)).body.requests.some(r=>r.ref===fresh.ref),'rattachée à Alice à sa lecture suivante');
   // Conflit réel : une demande au contact de Bruno, déjà rattachée à Alice (comme après un changement d'adresse futur).
   const disputed=await request('order',bruno,{ackedDaysAgo:2});
   await pool.query("INSERT INTO site_account_request (user_id,kind,request_ref) VALUES ($1,'order',$2)",[ids[alice],disputed.ref]);
   await linkRequests(pool,ids[bruno]);
   const owners=(await pool.query('SELECT user_id FROM site_account_request WHERE request_ref=$1',[disputed.ref])).rows;
   assert.deepEqual(owners,[{user_id:ids[alice]}],'toujours Alice, une seule association');
   assert.ok(!(await get('demandes',bCookies)).body.requests.some(r=>r.ref===disputed.ref));
   assert.equal((await pool.query('SELECT user_id FROM site_account_request WHERE request_ref=$1',[before1.ref])).rows[0].user_id,ids[alice]);
 });

 await t.test('chaque réponse de « Mes demandes », 404 comprise, est privée et jamais gardée en cache',async()=>{
   const responses={liste:await get('demandes',aCookies),detail:await get(`demandes/${before1.ref}`,aCookies),pdf:await get(`demandes/${before1.ref}/document`,aCookies),
     autrui:await get(`demandes/${bOrder.ref}`,aCookies),inconnue:await get('demandes/Q-inconnue-3',aCookies),pdfAutrui:await get(`demandes/${bOrder.ref}/document`,aCookies),sansSession:await get('demandes',jar())};
   for(const [name,r] of Object.entries(responses)){
     assert.equal(r.headers.get('cache-control'),'private, no-store',name); assert.equal(r.headers.get('vary'),'cookie',name);
   }
   assert.deepEqual([responses.autrui.status,responses.inconnue.status,responses.pdfAutrui.status],[404,404,404]);
   // Interrupteur éteint, paramètre dans l'adresse, méthode refusée : 404, privées elles aussi.
   const off=createAccountService(pool,{...env,SITE_ACCOUNT_REQUESTS_ENABLED:''});
   const refused={eteint:await get('demandes',aCookies,off),parametre:await get('demandes?x=1',aCookies),methode:await call(`demandes/${before1.ref}`,{cookies:aCookies})};
   for(const [name,r] of Object.entries(refused)){ assert.equal(r.status,404,name); assert.equal(r.headers.get('cache-control'),'private, no-store',name); assert.equal(r.headers.get('vary'),'cookie',name); }
 });

 await t.test('session à renouveler : le cookie renouvelé repart aussi sur les 404 et le 503',async()=>{
   const aliceId=(await pool.query('SELECT id FROM site_account_user WHERE email=$1',[alice])).rows[0].id;
   // Une session de plus d'un jour : la lecture suivante la prolonge et renvoie son cookie (updateAge d'un jour).
   const age=()=>pool.query(`UPDATE site_account_session SET "expiresAt"=now()+interval '5 days', "updatedAt"=now()-interval '2 days' WHERE "userId"=$1`,[aliceId]);
   const renewed=r=>r.headers.getSetCookie().some(c=>/session_token=[^;]+/.test(c));
   const broken=createAccountService(new Proxy(pool,{get(target,key){
     if(key==='query') return (text,...rest)=>typeof text==='string'&&/INSERT INTO site_account_request/.test(text)?Promise.reject(new Error('panne fictive')):target.query(text,...rest);
     const v=Reflect.get(target,key); return typeof v==='function'?v.bind(target):v; }}),env);
   const probes=[['detailAutrui',404,()=>get(`demandes/${bOrder.ref}`,aCookies)],['pdfAutrui',404,()=>get(`demandes/${bOrder.ref}/document`,aCookies)],['inconnue',404,()=>get('demandes/Q-inconnue-4',aCookies)],['panne',503,()=>get('demandes',aCookies,broken)]];
   for(const [name,status,probe] of probes){
     await age(); const r=await probe();
     assert.equal(r.status,status,name);
     assert.ok(renewed(r),`${name} : le cookie de session renouvelé repart (statut ${r.status})`);
     assert.equal(r.headers.get('cache-control'),'private, no-store',name); assert.equal(r.headers.get('vary'),'cookie',name);
   }
 });

 await t.test('compte redevenu non confirmé : la session ne lit plus rien et ne rattache plus rien',async()=>{
   const eve='eve@example.invalid';
   await register(eve); await confirm(eve); const eCookies=await login(eve);
   const id=(await pool.query('SELECT id FROM site_account_user WHERE email=$1',[eve])).rows[0].id;
   await pool.query('UPDATE site_account_user SET "emailVerified"=false WHERE id=$1',[id]);
   const own=await request('quote_request',eve,{ackedDaysAgo:2,pdf:true});
   for(const path of ['demandes',`demandes/${own.ref}`,`demandes/${own.ref}/document`]) assert.equal((await get(path,eCookies)).status,401,path);
   await linkRequests(pool,id);
   assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_request WHERE user_id=$1',[id])).rows[0].n,0,'aucun rattachement, même par un appel direct');
 });

 await t.test('détail et PDF de sa propre demande ; pas de PDF avant transmission',async()=>{
   const d=await get(`demandes/${bOrder.ref}`,bCookies);
   assert.equal(d.status,200); assert.equal(d.body.request.number,bOrder.number); assert.equal(d.body.request.transmission,'transmise');
   assert.deepEqual(d.body.request.lines,[{label:'Article fictif',quantity:2,unit_ht:'10.00',total_ht:'20.00'}]);
   assert.equal(d.body.request.total_ttc,'24.00'); assert.equal(d.body.request.document,true);
   const pdf=await get(`demandes/${bOrder.ref}/document`,bCookies);
   assert.equal(pdf.status,200); assert.equal(pdf.headers.get('content-type'),'application/pdf'); assert.equal(pdf.headers.get('cache-control'),'private, no-store');
   assert.equal(pdf.body.toString(),`%PDF-1.4 ${bOrder.ref}`);
   // Le PDF est déjà déposé mais la demande n'est pas transmise : il reste fermé, puis s'ouvre à la transmission.
   const waiting=await request('quote_request',bruno,{ackedDaysAgo:null,pdf:true});
   const w=await get(`demandes/${waiting.ref}`,bCookies); assert.equal(w.body.request.transmission,'recue'); assert.equal(w.body.request.document,false);
   assert.equal((await get(`demandes/${waiting.ref}/document`,bCookies)).status,404,'PDF présent, demande non transmise : fermé');
   await pool.query('UPDATE site_quote_request SET acked_at=now() WHERE quote_ref=$1',[waiting.ref]);
   assert.equal((await get(`demandes/${waiting.ref}`,bCookies)).body.request.document,true);
   const opened=await get(`demandes/${waiting.ref}/document`,bCookies);
   assert.equal(opened.status,200,'transmise : le même PDF s’ouvre'); assert.equal(opened.body.toString(),`%PDF-1.4 ${waiting.ref}`);
 });

 await t.test('sans session : 401 ; interrupteur éteint : 404, et les comptes eux-mêmes restent ouverts',async()=>{
   assert.equal((await get('demandes',jar())).status,401);
   const off=createAccountService(pool,{...env,SITE_ACCOUNT_REQUESTS_ENABLED:''});
   assert.equal((await get('demandes',aCookies,off)).status,404);
   assert.equal((await get(`demandes/${before1.ref}/document`,aCookies,off)).status,404);
   assert.equal((await get('session',aCookies,off)).status,200);
   const noAccounts=createAccountService(pool,{...env,SITE_ACCOUNTS_ENABLED:''});
   assert.equal((await get('demandes',aCookies,noAccounts)).status,404);
   assert.equal((await get('demandes?x=1',aCookies)).status,404,'aucun paramètre admis');
 });

 await t.test('conservation : avec un compte confirmé, gardée trois ans ; sans compte ou compte non confirmé, 30 jours',async()=>{
   const kept=await request('quote_request',alice,{ackedDaysAgo:40});
   const notYetLinked=await request('order','Bruno@example.invalid',{ackedDaysAgo:40});
   const tooOld=await request('quote_request',alice,{ackedDaysAgo:1100});
   const noAccount=await request('quote_request','camille@example.invalid',{ackedDaysAgo:40});
   await register('dora@example.invalid');
   const unconfirmed=await request('order','dora@example.invalid',{ackedDaysAgo:40});
   const erased=async ref=>(await pool.query("SELECT coordinates_erased_at IS NOT NULL AS e FROM site_quote_request WHERE quote_ref=$1 UNION ALL SELECT coordinates_erased_at IS NOT NULL FROM site_order WHERE order_ref=$1",[ref])).rows[0].e;
   const n=(await pool.query("SELECT site_purge_acknowledged_requests(interval '30 days', interval '1095 days') AS n")).rows[0].n;
   assert.equal(await erased(kept.ref),false,'compte confirmé, 40 jours : gardée');
   assert.equal(await erased(notYetLinked.ref),false,'même e-mail qu’un compte confirmé, pas encore rattachée : gardée');
   assert.equal(await erased(tooOld.ref),true,'au-delà de trois ans : effacée');
   assert.equal(await erased(noAccount.ref),true,'sans compte : 30 jours');
   assert.equal(await erased(unconfirmed.ref),true,'compte non confirmé : 30 jours');
   assert.equal(n,3);
   assert.ok(!(await get('demandes',aCookies)).body.requests.some(r=>r.ref===tooOld.ref),'une demande effacée ne s’affiche plus');
   await assert.rejects(pool.query("SELECT site_purge_acknowledged_requests(interval '30 days', interval '10 days')"),/plus courte/);
   const kept2=await request('quote_request',alice,{ackedDaysAgo:40});
   await pool.query("SELECT site_purge_acknowledged_requests(interval '30 days')");
   assert.equal(await erased(kept2.ref),false,'appel à un argument : trois ans avec un compte');
 });

 await t.test('compte supprimé : ses rattachements partent avec lui',async()=>{
   const id=(await pool.query("SELECT id FROM site_account_user WHERE email=$1",[alice])).rows[0].id;
   await pool.query('DELETE FROM site_account_user WHERE id=$1',[id]);
   assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_request WHERE user_id=$1',[id])).rows[0].n,0);
 });
});
