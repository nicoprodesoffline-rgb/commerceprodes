// Cercle C, PR 8 : le client efface son compte ; la Factory est simulée (signatures réelles, jeux partagés du contrat).
// Personnes, organismes et demandes entièrement inventés, sous example.invalid.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { migrate } from '../../scripts/db/migrate.mjs';
const require=createRequire(import.meta.url);
const build='../../.accounts-build/lib';
const { createAccountService }=require(`${build}/site-accounts/http.js`);
const { resetAccountLimits }=require(`${build}/site-ratelimit/accounts.js`);
const { validateErasureOrders, validateErasureAck, byteOrder }=require(`${build}/site-accounts/erasure-contract.js`);
const { erasureOrdersHttp, erasureAckHttp }=require(`${build}/site-accounts/erasure-routes.js`);
const { erasureHousekeeping }=require(`${build}/site-accounts/erasure.js`);
const { signRoute }=require(`${build}/site-requests-routes/keyring.js`);
const { sha256Hex, signResponse, RESPONSE_DOMAIN }=require(`${build}/site-publish/transport-gate.js`);
const { verify }=require('../../.accounts-build/c0/ts/src/signing.js');
const root=path.resolve(import.meta.dirname,'../..');
const fixtures=path.join(root,'lib/site-accounts/fixtures/site_account_erasure_v1');

test('contrat : jeux partagés recopiés à l’octet, mêmes verdicts que la Factory, tri des octets', ()=>{
 const sums=readFileSync(path.join(fixtures,'SHA256SUMS'),'utf8').trim().split('\n').map(l=>l.split(/\s+/));
 assert.equal(sums.length,23);
 for(const [digest,file] of sums) assert.equal(createHash('sha256').update(readFileSync(path.join(fixtures,file))).digest('hex'),digest,file);
 const expected=JSON.parse(readFileSync(path.join(fixtures,'VERDICTS.json'),'utf8'));
 for(const [name,verdict] of Object.entries(expected.verdicts.orders)) assert.equal(validateErasureOrders(JSON.parse(readFileSync(path.join(fixtures,'orders',`${name}.json`),'utf8'))).verdict,verdict,`orders/${name}`);
 for(const [name,verdict] of Object.entries(expected.verdicts.acks)) assert.equal(validateErasureAck(JSON.parse(readFileSync(path.join(fixtures,'acks',`${name}.json`),'utf8')),expected.ack_order).verdict,verdict,`acks/${name}`);
 assert.deepEqual(['b','B','a.1','A-1'].sort(byteOrder),['A-1','B','a.1','b'],'ordre des octets ASCII, comme sorted() en Python');
 assert.equal(validateErasureOrders({contract_version:'site_account_erasure_orders.v1',orders:[{order_id:'AE-2026-000001',requested_at:'2026-02-30T09:00:00Z',request_refs:[]}]}).verdict,'DATE_INVALID');
});

test('routes machine hors du proxy navigateur', ()=>{
 const literal=/matcher:\s*\[("[^"\n]+")\]/.exec(readFileSync(path.join(root,'proxy.ts'),'utf8'));
 const pattern=new RegExp('^'+JSON.parse(literal[1])+'$');
 for(const route of ['/api/site/accounts/erasures','/api/site/accounts/erasures/ack']) assert.equal(pattern.test(route),false,route);
 assert.equal(pattern.test('/compte/effacement'),true);
});

const baseUrl=process.env.SITE_TEST_DATABASE_URL;
assert.ok(baseUrl && /^prodes_site_[a-z0-9_]*_test$/.test(new URL(baseUrl).pathname.slice(1)), 'base dédiée requise, terminée par _test');
const dbName=`prodes_site_accounts_erasure_${process.pid}_${randomUUID().replaceAll('-', '').slice(0,12)}_test`;
const testUrl=new URL(baseUrl); testUrl.pathname=`/${dbName}`;
const adminUrl=new URL(testUrl.href); adminUrl.pathname='/postgres'; adminUrl.username='postgres'; adminUrl.password='';
const admin=new pg.Client({connectionString:adminUrl.href});
let pool, created=false, dir, env, service;
before(async()=>{
 await admin.connect(); await admin.query(`CREATE DATABASE "${dbName}" OWNER prodes_site`); created=true;
 pool=new pg.Pool({connectionString:testUrl.href,max:10}); await migrate(testUrl.href,()=>{});
 dir=await mkdtemp(path.join(tmpdir(),'accounts-erasure-')); await chmod(dir,0o700);
 env={SITE_ACCOUNTS_ENABLED:'1',SITE_ACCOUNT_REQUESTS_ENABLED:'1',SITE_ACCOUNT_ERASURE_ENABLED:'1',SITE_ACCOUNTS_SECRET:'uniquement-factice-pour-tests-0123456789',SITE_PUBLIC_ORIGIN:'http://localhost:3377',SITE_ACK_MAIL_MODE:'fichier',SITE_ACK_MAIL_DIR:dir};
 service=createAccountService(pool,env);
});
after(async()=>{if(pool) await pool.end(); if(created) await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`); await admin.end(); if(dir) await rm(dir,{recursive:true,force:true});});

const H='a'.repeat(64);
let seq=0;
async function request(kind,email,{pdf=false,acked=true}={}){
 seq++; const ref=`${kind==='order'?'O':'Q'}-effacement-${seq}`; const number=`${kind==='order'?'CMD':'DEV'}-2026-${String(seq).padStart(6,'0')}`;
 const contact={organisation:'Mairie fictive',name:`Personne ${seq}`,email,phone:'0100000000'};
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const table=kind==='order'?'site_order':'site_quote_request', col=kind==='order'?'order_ref':'quote_ref';
  if(kind==='order') { const o=await client.query(`INSERT INTO site_order (order_ref,idempotency_key,request_fingerprint,catalogue_sequence,contact,currency,total_amount,total_cents,status,access_token_sha256,created_at_utc,number,privacy_notice,amounts,acked_at,document_kind,document_pdf,document_sha256,document_deposited_at)
    VALUES ($1,$2,$3,1,$4,'EUR','20.00',2000,'RECEIVED',$3,'2026-11-02T10:00:00Z',$5,'v1',$6,${acked?'now()':'NULL'},$7,$8,$9,$10) RETURNING id`,
    [ref,`idem-${ref}`,H,contact,number,{total_ht:'20.00',total_tva:'4.00',total_ttc:'24.00'},pdf?'bon_de_commande':null,pdf?Buffer.from(`%PDF-1.4 ${ref}`):null,pdf?H:null,pdf?new Date():null]);
   await client.query(`INSERT INTO site_order_line (order_id,line_no,public_item_key,variant_axes,quantity,catalogue_sequence,rate_id,unit_amount,unit_cents,currency,tax_basis_or_status,offer_price_version_public,line_total,line_total_cents,item_label)
    VALUES ($1,1,'PI-012345678','{}',2,1,'rate-1','10.00',1000,'EUR','HT','v1','20.00',2000,'Article fictif')`,[o.rows[0].id]);
  } else { const q=await client.query(`INSERT INTO site_quote_request (quote_ref,idempotency_key,request_fingerprint,contact,status,access_token_sha256,created_at_utc,number,privacy_notice,amounts,acked_at,document_kind,document_pdf,document_sha256,document_deposited_at)
    VALUES ($1,$2,$3,$4,'RECEIVED',$3,'2026-11-01T10:00:00Z',$5,'v1',$6,${acked?'now()':'NULL'},$7,$8,$9,$10) RETURNING id`,
    [ref,`idem-${ref}`,H,contact,number,{total_ht:'10.00',total_tva:'2.00',total_ttc:'12.00'},pdf?'demande_de_devis':null,pdf?Buffer.from(`%PDF-1.4 ${ref}`):null,pdf?H:null,pdf?new Date():null]);
   await client.query(`INSERT INTO site_quote_line (quote_id,line_no,public_item_key,variant_axes,quantity,priced,item_label) VALUES ($1,1,'PI-012345678','{}',2,false,'Article fictif')`,[q.rows[0].id]);
  }
  await client.query('COMMIT');
  return {ref,number,table,col};
 } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
}
/** L'accusé au client d'une demande, écrit en mode fichier : la ligne et son fichier, nommé comme le fait la file. */
async function ackFile(req,email){
 const createdAt=new Date('2026-11-03T08:00:00Z');
 await pool.query(`INSERT INTO site_ack_mail (object_ref,event_type,number,mode,state,recipient,subject,body,created_at) VALUES ($1,$2,$3,'fichier','ecrit_fichier',$4,'Accusé fictif','Corps fictif',$5)`,
  [req.ref,req.table==='site_order'?'order.received':'quote.requested',req.number,email,createdAt]);
 const file=path.join(dir,`${req.number}-${createdAt.toISOString().replace(/[-:.]/g,'')}.eml`); await writeFile(file,`To: ${email}\r\n`,{mode:0o600}); return path.basename(file);
}

const jar=()=>new Map();
async function call(action,{method='POST',body={},cookies=jar(),svc=service}={}){
 const req=new Request(`${env.SITE_PUBLIC_ORIGIN}/api/compte/${action}`,{method,headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'application/json',cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join('; ')},...(method==='POST'?{body:JSON.stringify(body)}:{})});
 resetAccountLimits();
 const r=await svc.handle(req);
 for(const c of r.headers.getSetCookie()){const pair=c.split(';')[0];const i=pair.indexOf('=');if(pair.slice(i+1))cookies.set(pair.slice(0,i),pair.slice(i+1));else cookies.delete(pair.slice(0,i));}
 const type=r.headers.get('content-type')??'';
 return {status:r.status,headers:r.headers,body:type.includes('json')?await r.json():null};
}
const password='Une phrase fictive assez longue 123!';
async function account(email){
 assert.equal((await call('register',{body:{name:'Personne fictive',email,password,phone:'0100000000',customerType:'collectivite'}})).status,202);
 const link=(await pool.query("SELECT m.body FROM site_account_mail m JOIN site_account_user u ON u.id=m.user_id WHERE m.kind='confirm' AND u.email=$1 ORDER BY m.created_at DESC LIMIT 1",[email])).rows[0].body;
 assert.equal((await call('confirm',{body:{token:/#token=([^\s]+)/.exec(link)[1]}})).status,200);
 const cookies=jar(); assert.equal((await call('login',{body:{email,password},cookies})).status,200); return cookies;
}
/** Où une valeur apparaît encore : toute colonne texte, JSON ou tableau de texte de toute table du schéma. */
async function traces(value){
 const cols=(await pool.query(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public' AND data_type IN ('text','jsonb','json','ARRAY','character varying','bytea')`)).rows;
 const found=[];
 for(const {table_name,column_name} of cols){
  const r=await pool.query(`SELECT count(*)::int n FROM "${table_name}" WHERE position(lower($1) in lower("${column_name}"::text))>0`,[value]);
  if(r.rows[0].n) found.push(`${table_name}.${column_name}`);
 }
 return found.sort();
}

// La Factory simulée : clés inventées, signature des requêtes et des réponses par les fonctions réelles du site.
const secret='valeur-inventee-pour-essai-000000000000';
const keyring={keys:[{key_id:'essai-effacements-lecture',scope:'site_accounts.erasures_read',status:'ACTIVE',secret_utf8:secret},{key_id:'essai-effacements-accuse',scope:'site_accounts.erasures_ack',status:'ACTIVE',secret_utf8:secret}]};
const ackKeys={keys:[{key_id:'essai-accuse-site',scope:'activation_ack',status:'ACTIVE',secret_utf8:secret}]};
const deps=(over={})=>({pool,env,keyring:()=>keyring,sign:(req,res)=>signResponse(ackKeys,'essai-accuse-site',req.headers,res),...over});
function factory(method,url,body=new Uint8Array(),{at=new Date().toISOString().replace(/\.\d{3}Z$/,'Z'),nonce=randomBytes(16).toString('hex')}={}){
 const scope=url.endsWith('/ack')?'site_accounts.erasures_ack':'site_accounts.erasures_read', key=scope.endsWith('ack')?'essai-effacements-accuse':'essai-effacements-lecture';
 const u=new URL(url);
 return new Request(url,{method,headers:{'x-c0-key-id':key,'x-c0-issued-at':at,'x-c0-nonce':nonce,'x-c0-request-signature':signRoute(keyring,key,scope,{method,path:u.pathname+u.search,body_sha256:sha256Hex(body),issued_at_utc:at,nonce}),...(method==='POST'?{'content-type':'application/json'}:{})},...(method==='POST'?{body}:{})});
}
const ORDERS='https://site.example.invalid/api/site/accounts/erasures', ACK='https://site.example.invalid/api/site/accounts/erasures/ack';
async function readOrders(over){
 const req=factory('GET',ORDERS); const res=await erasureOrdersHttp(req,deps(over)); const bytes=new Uint8Array(await res.arrayBuffer());
 return {status:res.status,res,req,bytes,doc:res.status===200?JSON.parse(Buffer.from(bytes).toString()):null};
}
async function sendAck(ack,over){const bytes=new TextEncoder().encode(JSON.stringify(ack));const res=await erasureAckHttp(factory('POST',ACK,bytes),deps(over));return {status:res.status,body:await res.json()};}

test('effacer son compte : réauthentification, tout supprimé d’un coup, suivi jusqu’à l’accusé de la Factory', async t=>{
 const alice='alice.effacement@example.invalid', bruno='bruno.effacement@example.invalid';
 let aCookies, q1, o2, other, aliceFiles, aliceId, suivi, order;

 await t.test('interrupteur éteint : ni bouton ni route, la Factory lit « pas encore »',async()=>{
  const off={...env,SITE_ACCOUNT_ERASURE_ENABLED:''};
  assert.equal((await call('effacer',{body:{password},svc:createAccountService(pool,off)})).status,404);
  assert.equal((await call('effacement',{body:{suivi:'x'.repeat(43)},svc:createAccountService(pool,off)})).status,404,'le suivi aussi');
  // Sans base fournie : l'interrupteur répond avant toute ouverture de base ou de trousseau (sinon 503).
  for(const route of [erasureOrdersHttp,erasureAckHttp]) assert.equal((await route(new Request(ORDERS,{method:route===erasureAckHttp?'POST':'GET',...(route===erasureAckHttp?{body:'{}'}:{})}),{env:off})).status,404);
 });

 await t.test('mauvais mot de passe : refus, le compte et ses demandes restent',async()=>{
  aCookies=await account(alice); await account(bruno);
  q1=await request('quote_request',alice,{pdf:true});
  assert.equal((await call('demandes',{method:'GET',cookies:aCookies})).status,200,'« Mes demandes » ouvert : la demande se rattache');
  o2=await request('order',alice.toUpperCase(),{pdf:true}); // jamais ouverte dans le compte : rattachée au clic
  other=await request('order',bruno,{pdf:true});
  aliceFiles=[await ackFile(q1,alice)]; const brunoFile=await ackFile(other,bruno);
  aliceId=(await pool.query('SELECT id FROM site_account_user WHERE email=$1',[alice])).rows[0].id;
  await pool.query(`INSERT INTO site_account_cart (user_id,revision,lines) VALUES ($1,1,'[{"public_item_key":"PI-012345678","variant_axes":{},"quantity":2}]')`,[aliceId]);
  // Le carnet (#39) : une livraison et une facturation fictives, effacées avec le compte.
  await pool.query("INSERT INTO site_account_address (user_id,kind,name,line1,postal_code,city) VALUES ($1,'delivery','Carnet Fictif Livraison','1 rue Fictive-Carnet','00000','Villefictive'),($1,'billing','Carnet Fictif Facturation','2 rue Fictive-Carnet','00000','Villefictive')",[aliceId]);
  aliceFiles.push(...(await pool.query('SELECT id FROM site_account_mail WHERE user_id=$1 AND file_written_at IS NOT NULL',[aliceId])).rows.map(r=>`compte-${r.id}.eml`));
  assert.equal(aliceFiles.length,2); const files=await readdir(dir); for(const f of [...aliceFiles,brunoFile]) assert.ok(files.includes(f),f);
  for(const body of [{password:'Une autre phrase fictive tout aussi longue'},{},{password:''}]){
   const r=await call('effacer',{body,cookies:aCookies}); assert.equal(r.status,401); assert.match(r.body.message,/n’est pas effacé/);
  }
  assert.equal((await call('effacer',{body:{password},cookies:jar()})).status,401,'sans session');
  assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_user WHERE id=$1',[aliceId])).rows[0].n,1);
  assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_erasure')).rows[0].n,0);
 });

 await t.test('le bon mot de passe : sessions coupées, compte supprimé, coordonnées et fichiers effacés ; numéros et montants gardés',async()=>{
  const second=jar(); assert.equal((await call('login',{body:{email:alice,password},cookies:second})).status,200,'une deuxième session, sur un autre appareil');
  // Le site est passé au mode gardé depuis : les fichiers écrits avant restent à supprimer. Le dossier refuse d'abord la suppression.
  const garde=createAccountService(pool,{...env,SITE_ACK_MAIL_MODE:'garde'});
  await chmod(dir,0o500);
  let r;
  try { r=await call('effacer',{body:{password},cookies:aCookies,svc:garde}); } finally { await chmod(dir,0o700); }
  assert.equal(r.status,200,'une suppression de fichier refusée n’annule pas l’effacement validé'); assert.equal(r.body.state,'en_cours');
  assert.deepEqual((await pool.query('SELECT name FROM site_account_erasure_file ORDER BY name')).rows.map(x=>x.name),[...aliceFiles].sort(),'les fichiers attendent dans la file');
  for(const f of aliceFiles) assert.ok((await readdir(dir)).includes(f),`encore là : ${f}`);
  assert.deepEqual(await erasureHousekeeping(pool,{...env,SITE_ACK_MAIL_MODE:'garde'}),{forgotten:0,removed:2},'repris au geste suivant');
  assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_erasure_file')).rows[0].n,0); assert.match(r.body.suivi,/^\/compte\/effacement#suivi=[A-Za-z0-9_-]{43}$/);
  suivi=r.body.suivi.split('=')[1];
  assert.ok(r.headers.getSetCookie().some(c=>/^prodes-account\.session_token=;.*Max-Age=0/.test(c)),'cookie de session rendu caduc');
  for(const cookies of [aCookies,second]) assert.equal((await call('session',{method:'GET',cookies})).body.user,null,'aucune session ne survit');
  assert.equal((await call('login',{body:{email:alice,password}})).status,401);
  assert.deepEqual(await traces(aliceId),[],'aucune ligne ne garde l’identifiant du compte');
  assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_cart')).rows[0].n,0,'le panier du compte est effacé avec lui');
  assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_address WHERE user_id=$1',[aliceId])).rows[0].n,0,'le carnet est effacé avec lui');
  assert.deepEqual(await traces('Fictive-Carnet'),[],'aucune adresse du carnet ne reste, nulle part');
  assert.deepEqual(await traces(alice),['site_account_erasure_notice.recipient'],'l’adresse n’est plus que dans la table du message de fin');
  for(const req of [q1,o2]){
   const row=(await pool.query(`SELECT contact, number, amounts, document_pdf, coordinates_erased_at FROM ${req.table} WHERE ${req.col}=$1`,[req.ref])).rows[0];
   assert.deepEqual(row.contact,{}); assert.equal(row.document_pdf,null); assert.ok(row.coordinates_erased_at); assert.equal(row.number,req.number); assert.ok(row.amounts.total_ttc);
  }
  assert.ok((await pool.query('SELECT document_pdf FROM site_order WHERE order_ref=$1',[other.ref])).rows[0].document_pdf,'la commande d’un autre client ne bouge pas');
  const files=await readdir(dir); for(const f of aliceFiles) assert.ok(!files.includes(f),`fichier supprimé : ${f}`);
  assert.equal(files.filter(f=>f.startsWith('CMD-')).length,1,'l’accusé de l’autre client reste');
  order=(await pool.query('SELECT order_id, requested_at, request_refs FROM site_account_erasure')).rows[0];
  assert.match(order.order_id,/^AE-[0-9]{4}-000001$/); assert.deepEqual(order.request_refs,[o2.ref,q1.ref].sort(byteOrder)); assert.equal(order.requested_at.getMilliseconds(),0);
 });

 await t.test('toute table rattachée à un compte s’efface avec lui (schéma) ; un ordre ne se réécrit ni ne se supprime',async()=>{
  const fks=(await pool.query(`SELECT c.conrelid::regclass::text AS t, c.confdeltype FROM pg_constraint c WHERE c.contype='f' AND c.confrelid='site_account_user'::regclass`)).rows;
  assert.ok(fks.length>=8,'sessions, mot de passe, deuxième preuve, liens, messages, rattachements, panier, carnet');
  assert.ok(fks.some(fk=>fk.t==='site_account_cart')); assert.ok(fks.some(fk=>fk.t==='site_account_address'),'le carnet est rattaché au compte'); for(const fk of fks) assert.equal(fk.confdeltype,'c',`${fk.t} : ON DELETE CASCADE exigé`);
  await assert.rejects(pool.query('UPDATE site_account_erasure SET request_refs=$1',[[]]),/seul l'accusé/);
  await assert.rejects(pool.query('DELETE FROM site_account_erasure'),/ne se supprime pas/);
 });

 await t.test('suivi : « en cours » par le lien privé ; un lien faux ou incomplet répond pareil',async()=>{
  const r=await call('effacement',{body:{suivi}}); assert.equal(r.status,200); assert.equal(r.body.state,'en_cours');
  const wrong=await call('effacement',{body:{suivi:'x'.repeat(43)}}), short=await call('effacement',{body:{suivi:'court'}});
  assert.equal(wrong.status,404); assert.deepEqual(wrong.body,short.body);
 });

 await t.test('la Factory lit l’ordre : signé, conforme au contrat, sans coordonnée ; refus opaques hors signature',async()=>{
  const read=await readOrders();
  assert.equal(read.status,200); assert.equal(validateErasureOrders(read.doc).verdict,'ACCEPTED');
  assert.deepEqual(read.doc.orders,[{order_id:order.order_id,requested_at:order.requested_at.toISOString().replace('.000',''),request_refs:order.request_refs}]);
  assert.ok(!Buffer.from(read.bytes).toString().includes('@'),'aucune adresse dans le lot');
  assert.equal(verify(ackKeys,'essai-accuse-site',read.res.headers.get('x-c0-response-signature'),'activation_ack',RESPONSE_DOMAIN,{request_nonce:read.req.headers.get('x-c0-nonce'),http_status:200,body_sha256:sha256Hex(read.bytes)}),true);
  const replay=read.req; assert.equal((await erasureOrdersHttp(new Request(replay.url,{headers:replay.headers}),deps())).status,401,'nonce rejoué');
  assert.equal((await erasureOrdersHttp(new Request(ORDERS),deps())).status,401,'non signé');
  assert.equal((await erasureOrdersHttp(factory('GET',ORDERS.replace('https','http')),deps())).status,403,'HTTP distant');
  assert.equal((await readOrders({sign:async(_,r)=>r})).status,503,'sans clé d’accusé, aucun 200 non signé');
  assert.equal((await readOrders({keyring:()=>({keys:[]})})).status,503,'clé de lecture absente');
 });

 await t.test('accusé : refusé s’il ne rend pas exactement les références ; accepté, rejoué à l’identique ; un autre refusé',async()=>{
  const good={contract_version:'site_account_erasure_ack.v1',order_id:order.order_id,erased:[q1.ref],unknown:[o2.ref],done_at:'2026-11-29T10:00:00Z'};
  assert.deepEqual(await sendAck({...good,unknown:[]}),{status:422,body:{accepted:false,error_codes:['ACK_REFS_MISMATCH']}});
  assert.equal((await sendAck({...good,order_id:'AE-2026-999999'})).status,404);
  assert.equal((await call('effacement',{body:{suivi}})).body.state,'en_cours','un accusé refusé ne ferme rien');
  assert.deepEqual(await sendAck(good),{status:200,body:{accepted:true}});
  assert.equal((await call('effacement',{body:{suivi}})).body.state,'effectue');
  assert.deepEqual(await sendAck(good),{status:200,body:{accepted:true}},'le même accusé renvoyé : accepté de nouveau');
  assert.equal((await sendAck({...good,done_at:'2026-11-29T11:00:00Z'})).status,409);
  assert.deepEqual((await readOrders()).doc.orders,[],'un ordre accusé ne repart plus');
 });

 await t.test('message « effacement effectué » écrit en mode fichier, puis l’adresse supprimée partout',async()=>{
  const notes=(await readdir(dir)).filter(f=>f.startsWith('compte-effacement-'));
  assert.equal(notes.length,1);
  const eml=await readFile(path.join(dir,notes[0]),'utf8');
  assert.match(Buffer.from(eml.split('\r\n\r\n')[1].replace(/\s/g,''),'base64').toString(),/Destinataire d'essai : alice\.effacement@example\.invalid\n\nVotre compte PRODES est effacé, ainsi que vos coordonnées dans vos demandes\./,'compte avec des demandes : le texte long');
  assert.deepEqual(await traces(alice),[],'plus aucune trace de l’adresse en base');
  const queued=(await pool.query('SELECT name, due_at FROM site_account_erasure_file')).rows;
  assert.equal(queued.length,1); assert.equal(queued[0].name,notes[0]);
  assert.ok(queued[0].due_at>new Date(Date.now()+6.9*86400000)&&queued[0].due_at<=new Date(Date.now()+7*86400000),'le message lui-même est dû à la fin des sept jours');
  await pool.query("UPDATE site_account_erasure_file SET due_at=now()");
  assert.equal((await erasureHousekeeping(pool,env)).removed,1);
  assert.ok(!(await readdir(dir)).includes(notes[0]),'au-delà de sept jours, l’adresse ne survit pas non plus en fichier');
 });

 await t.test('aucune réapparition : un nouveau compte à la même adresse ne retrouve pas les demandes effacées',async()=>{
  const again=await account(alice);
  assert.deepEqual((await call('demandes',{method:'GET',cookies:again})).body.requests,[]);
 });
});

test('deuxième preuve active : le code est exigé ; compte sans demande : aucun ordre, rien n’attend la Factory, l’adresse n’est pas gardée', async t=>{
 const carla='carla.effacement@example.invalid';
 const cookies=await account(carla);
 const setup=await call('two-factor/enable',{body:{password},cookies});
 const { createOTP }=await import('@better-auth/utils/otp'); const secret32=new URL(setup.body.totpURI).searchParams.get('secret');
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits='';for(const c of secret32.replace(/=/g,'')) bits+=alphabet.indexOf(c).toString(2).padStart(5,'0');const bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));
 const totp=()=>createOTP(Buffer.from(bytes).toString(),{digits:6,period:30}).totp();
 assert.equal((await call('two-factor/verify-totp',{body:{code:await totp()},cookies})).status,200);
 const missing=await call('effacer',{body:{password},cookies}); assert.equal(missing.status,401); assert.match(missing.body.message,/code/);
 assert.equal((await call('effacer',{body:{password,code:'000000'},cookies})).status,401);
 assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_user WHERE email=$1',[carla])).rows[0].n,1);
 const orders=async()=>(await pool.query('SELECT count(*)::int n FROM site_account_erasure')).rows[0].n;
 const beforeOrders=await orders(), notes=async()=>(await readdir(dir)).filter(f=>f.startsWith('compte-effacement-')).length, beforeNotes=await notes();
 const r=await call('effacer',{body:{password,code:await totp()},cookies}); assert.equal(r.status,200);
 assert.deepEqual([r.body.state,r.body.suivi],['effectue','/compte/effacement#effectue=1']);
 assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_user WHERE email=$1',[carla])).rows[0].n,0);
 assert.equal(await orders(),beforeOrders,'aucun ordre pour la Factory');
 assert.equal(await notes(),beforeNotes+1,'le message « effacé » est écrit tout de suite, sans attendre d’accusé');
 assert.deepEqual(await traces(carla),[],'l’adresse n’est gardée dans aucune table');
 const bodies=await Promise.all((await readdir(dir)).filter(f=>f.startsWith('compte-effacement-')).map(async f=>Buffer.from((await readFile(path.join(dir,f),'utf8')).split('\r\n\r\n')[1].replace(/\s/g,''),'base64').toString()));
 const mine=bodies.find(b=>b.includes(carla));
 assert.equal(mine,`Destinataire d'essai : ${carla}\n\nVotre compte PRODES est effacé.`,'compte sans demande : la phrase courte, rien sur des demandes');
 assert.match(readFileSync(path.join(root,'components/account/account-erasure.tsx'),'utf8'),/has\("effectue"\)/);
});

test('compte avec une demande encore non lue par la Factory, jamais ouverte dans le compte : ordre normal avec sa référence', async()=>{
 const dina='dina.effacement@example.invalid';
 const cookies=await account(dina);
 const q=await request('quote_request',dina,{acked:false});
 assert.equal((await pool.query('SELECT acked_at FROM site_quote_request WHERE quote_ref=$1',[q.ref])).rows[0].acked_at,null);
 const r=await call('effacer',{body:{password},cookies}); assert.equal(r.status,200); assert.equal(r.body.state,'en_cours');
 assert.ok((await readOrders()).doc.orders.some(o=>o.request_refs.includes(q.ref)));
});

test('deux derniers accusés d’un même effacement, simultanés : un seul message, l’adresse supprimée', async()=>{
 const statusHash='b'.repeat(64);
 for(const n of [900001,900002]) await pool.query("INSERT INTO site_account_erasure (order_id,requested_at,request_refs,status_hash) VALUES ($1,date_trunc('second',now()),'{}',$2)",[`AE-2026-${n}`,statusHash]);
 await pool.query("INSERT INTO site_account_erasure_notice (status_hash,recipient,keep_until) VALUES ($1,'dora.effacement@example.invalid',now()+interval '7 days')",[statusHash]);
 const before=(await readdir(dir)).filter(f=>f.startsWith('compte-effacement-')).length;
 const ack=n=>({contract_version:'site_account_erasure_ack.v1',order_id:`AE-2026-${n}`,erased:[],unknown:[],done_at:'2026-11-29T10:00:00Z'});
 // Base d'essai seulement : une pause après la mise à jour d'un ordre fait se chevaucher les deux transactions.
 await pool.query("CREATE FUNCTION essai_pause() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(0.5); RETURN NEW; END $$");
 await pool.query("CREATE TRIGGER essai_pause AFTER UPDATE ON site_account_erasure FOR EACH ROW EXECUTE FUNCTION essai_pause()");
 let answers;
 try { answers=await Promise.all([sendAck(ack(900001)),sendAck(ack(900002))]); }
 finally { await pool.query('DROP TRIGGER essai_pause ON site_account_erasure'); await pool.query('DROP FUNCTION essai_pause()'); }
 assert.deepEqual(answers.map(a=>a.status),[200,200]);
 assert.equal((await readdir(dir)).filter(f=>f.startsWith('compte-effacement-')).length,before+1,'le message est écrit une fois');
 assert.deepEqual(await traces('dora.effacement@example.invalid'),[]);
});

test('file des fichiers : un fichier refusé reste en file sans retenir les suivants', async()=>{
 const { mkdir }=await import('node:fs/promises');
 await mkdir(path.join(dir,'a-refuse.eml')); // un dossier à ce nom : la suppression échoue, autrement que par « absent »
 await writeFile(path.join(dir,'b-libre.eml'),'fictif',{mode:0o600});
 await pool.query("INSERT INTO site_account_erasure_file (name,due_at) VALUES ('a-refuse.eml',now()-interval '1 minute'),('b-libre.eml',now())");
 for(const pass of [1,2]){
  const r=await erasureHousekeeping(pool,env);
  assert.equal(r.removed,pass===1?1:0,`passage ${pass}`);
  assert.deepEqual((await pool.query("SELECT name FROM site_account_erasure_file WHERE name IN ('a-refuse.eml','b-libre.eml')")).rows.map(x=>x.name),['a-refuse.eml']);
 }
 assert.ok(!(await readdir(dir)).includes('b-libre.eml'));
});
