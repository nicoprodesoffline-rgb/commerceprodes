// Purge des comptes inactifs : 1 095 jours sans connexion ni demande, un préavis 30 jours avant, puis l'effacement existant.
// Personnes et demandes inventées, sous example.invalid ; horloge passée en paramètre ; base jetable.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { migrate } from '../../scripts/db/migrate.mjs';
const require=createRequire(import.meta.url);
const { purgeInactiveAccounts }=require('../../.accounts-build/lib/site-accounts/purge.js');
const root=path.resolve(import.meta.dirname,'../..');

const baseUrl=process.env.SITE_TEST_DATABASE_URL;
assert.ok(baseUrl && /^prodes_site_[a-z0-9_]*_test$/.test(new URL(baseUrl).pathname.slice(1)), 'base dédiée requise, terminée par _test');
const dbName=`prodes_site_accounts_purge_${process.pid}_${randomUUID().replaceAll('-', '').slice(0,12)}_test`;
const testUrl=new URL(baseUrl); testUrl.pathname=`/${dbName}`;
const adminUrl=new URL(testUrl.href); adminUrl.pathname='/postgres'; adminUrl.username='postgres'; adminUrl.password='';
const admin=new pg.Client({connectionString:adminUrl.href});
let pool, created=false, dir, env;
before(async()=>{
 await admin.connect(); await admin.query(`CREATE DATABASE "${dbName}" OWNER prodes_site`); created=true;
 pool=new pg.Pool({connectionString:testUrl.href,max:10}); await migrate(testUrl.href,()=>{});
 dir=await mkdtemp(path.join(tmpdir(),'accounts-purge-')); await chmod(dir,0o700);
 env={SITE_ACCOUNTS_ENABLED:'1',SITE_ACCOUNT_ERASURE_ENABLED:'1',SITE_ACCOUNT_PURGE_ENABLED:'1',SITE_ACCOUNTS_SECRET:'uniquement-factice-pour-tests-0123456789',SITE_PUBLIC_ORIGIN:'http://localhost:3377',SITE_ACK_MAIL_MODE:'fichier',SITE_ACK_MAIL_DIR:dir};
});
after(async()=>{if(pool) await pool.end(); if(created) await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`); await admin.end(); if(dir) await rm(dir,{recursive:true,force:true});});

const DAY=86_400_000;
const NOW=new Date('2030-03-15T12:00:00Z');
const ago=(days,from=NOW)=>new Date(from.getTime()-days*DAY);
const later=(days)=>new Date(NOW.getTime()+days*DAY);
/** Un compte confirmé dont la dernière connexion date de `idle` jours avant NOW. */
async function account(idle,{verified=true,email}={}){
 const id=randomUUID(), mail=email??`compte-${id.slice(0,8)}@example.invalid`, at=ago(idle);
 await pool.query('INSERT INTO site_account_user(id,name,email,"emailVerified",phone,"customerType","createdAt","lastLoginAt") VALUES($1,$2,$3,$4,$5,$6,$7,$7)',[id,'Personne fictive',mail,verified,'0100000000','collectivite',at]);
 return {id,email:mail};
}
let seq=0;
async function quote(email,createdAt){
 seq++; const ref=`Q-purge-${seq}`;
 const client=await pool.connect();
 try{
 await client.query('BEGIN');
 const q=await client.query(`INSERT INTO site_quote_request (quote_ref,idempotency_key,request_fingerprint,contact,status,access_token_sha256,created_at_utc,number,privacy_notice,amounts,acked_at)
   VALUES ($1,$2,$3,$4,'RECEIVED',$3,$5,$6,'v1',$7,now()) RETURNING id`,[ref,`idem-${ref}`,'a'.repeat(64),{organisation:'Mairie fictive',name:'Personne fictive',email,phone:null},createdAt.toISOString().replace(/\.\d{3}Z$/,'Z'),`DEV-2030-${String(seq).padStart(6,'0')}`,{total_ht:'10.00',total_tva:'2.00',total_ttc:'12.00'}]);
 await client.query(`INSERT INTO site_quote_line (quote_id,line_no,public_item_key,variant_axes,quantity,priced,item_label) VALUES ($1,1,'PI-012345678','{}',2,false,'Article fictif')`,[q.rows[0].id]);
 await client.query('COMMIT');
 } finally { client.release(); }
 return ref;
}
const exists=async id=>(await pool.query('SELECT 1 FROM site_account_user WHERE id=$1',[id])).rowCount===1;
const mails=async id=>(await pool.query("SELECT id,body,subject,recipient,file_written_at FROM site_account_mail WHERE user_id=$1 AND kind='inactivity_notice' ORDER BY created_at",[id])).rows;
const snapshot=async()=>JSON.stringify([(await pool.query('SELECT * FROM site_account_user ORDER BY id')).rows,(await pool.query('SELECT * FROM site_account_mail ORDER BY id')).rows,(await pool.query('SELECT * FROM site_account_purge_notice ORDER BY user_id')).rows,(await readdir(dir)).sort()]);
const run=(now,{apply=true,over={}}={})=>purgeInactiveAccounts(pool,{...env,...over},{now,apply});
const reset=()=>pool.query('DELETE FROM site_account_user');

test('réglages : purge, effacement ou comptes éteints, ou messages hors du mode fichier → rien n’est fait', async()=>{
 await reset(); const old=await account(2000); const before=await snapshot();
 for(const over of [{SITE_ACCOUNT_PURGE_ENABLED:''},{SITE_ACCOUNT_PURGE_ENABLED:undefined},{SITE_ACCOUNT_ERASURE_ENABLED:''},{SITE_ACCOUNTS_ENABLED:''}]){
  const r=await run(NOW,{over}); assert.equal(r.state,'eteint'); assert.deepEqual([r.warned,r.purged],[[],[]]);
 }
 assert.equal((await run(NOW,{over:{SITE_ACK_MAIL_MODE:'garde'}})).state,'mail_hors_fichier');
 assert.equal(await snapshot(),before); assert.equal(await exists(old.id),true);
});

test('compte actif, ou à 31 jours de l’échéance : rien ; à 30 jours : un préavis en fichier ; à 29 jours : pas de second', async()=>{
 await reset();
 const active=await account(10), j31=await account(1095-31), j30=await account(1095-30);
 const first=await run(NOW);
 assert.deepEqual(first.warned,[j30.id]); assert.deepEqual(first.purged,[]);
 assert.deepEqual([(await mails(active.id)).length,(await mails(j31.id)).length],[0,0]);
 const [mail]=await mails(j30.id);
 assert.equal(mail.recipient,j30.email); assert.ok(mail.file_written_at);
 assert.match(mail.body,/sera supprimé le 14\/04\/2030 faute d’activité/); assert.match(mail.body,/Connectez-vous/);
 assert.ok((await readdir(dir)).includes(`compte-${mail.id}.eml`));
 const again=await run(later(1));
 assert.deepEqual(again.warned,[j31.id],'le compte à J-31 arrive à son tour');
 assert.equal((await mails(j30.id)).length,1,'jamais deux préavis pour la même échéance');
});

test('une demande récente, rattachée ou de la même adresse confirmée, compte comme une activité ; non confirmée, non', async()=>{
 await reset();
 const byMail=await account(2000), linked=await account(2000), unverified=await account(2000,{verified:false});
 await quote(byMail.email,ago(100)); await quote(unverified.email,ago(100));
 const ref=await quote('autre-adresse@example.invalid',ago(100));
 await pool.query("INSERT INTO site_account_request(user_id,kind,request_ref) VALUES($1,'quote_request',$2)",[linked.id,ref]);
 assert.deepEqual((await run(NOW)).warned,[unverified.id]);
});

test('sans préavis, jamais effacé, même très ancien : le premier passage prévient et laisse 30 jours entiers', async()=>{
 await reset(); const old=await account(3000);
 const first=await run(NOW);
 assert.deepEqual([first.warned,first.purged],[[old.id],[]]); assert.equal(await exists(old.id),true);
 assert.match((await mails(old.id))[0].body,/14\/04\/2030/);
 assert.deepEqual((await run(later(29))).purged,[]); assert.equal(await exists(old.id),true);
});

test('J0 après préavis : effacé par le chemin existant — ordre pour la Factory, coordonnées et préavis retirés, journal sans donnée personnelle', async t=>{
 await reset(); const old=await account(1095-30);
 const ref=await quote(old.email,ago(1095));
 await run(NOW); const [mail]=await mails(old.id);
 const logged=[]; for(const level of ['log','warn','error','info']) t.mock.method(console,level,(...a)=>logged.push(a.join(' ')));
 const done=await run(later(30));
 assert.deepEqual(done.purged,[old.id]); assert.equal(await exists(old.id),false);
 const order=(await pool.query('SELECT request_refs FROM site_account_erasure ORDER BY order_id DESC LIMIT 1')).rows[0];
 assert.deepEqual(order.request_refs,[ref]);
 assert.equal((await pool.query('SELECT coordinates_erased_at IS NOT NULL AS gone FROM site_quote_request WHERE quote_ref=$1',[ref])).rows[0].gone,true);
 assert.equal((await readdir(dir)).includes(`compte-${mail.id}.eml`),false);
 assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_purge_notice')).rows[0].n,0);
 assert.doesNotMatch(logged.join('\n')+JSON.stringify(done),/@example\.invalid|Personne fictive/);
 assert.deepEqual((await run(later(31))).purged,[],'rejouer ne fait rien de plus');
});

test('une connexion après le préavis annule la purge ; trois ans plus tard, un nouveau préavis repart', async()=>{
 await reset(); const who=await account(1095-30);
 await run(NOW);
 await pool.query('UPDATE site_account_user SET "lastLoginAt"=$2 WHERE id=$1',[who.id,later(5)]);
 const r=await run(later(40));
 assert.deepEqual([r.purged,r.cancelled],[[],[who.id]]); assert.equal(await exists(who.id),true);
 const next=await run(later(5+1095-30));
 assert.deepEqual(next.warned,[who.id]); assert.equal((await mails(who.id)).length,2);
});

test('essai à blanc : mêmes listes, rien d’écrit', async()=>{
 await reset(); const warn=await account(1095-30);
 const due=await account(1095-30); await run(NOW);
 const fresh=await account(1095-30); const before=await snapshot();
 const r=await run(later(30),{apply:false});
 assert.equal(r.state,'a_blanc'); assert.deepEqual(r.warned,[fresh.id]); assert.deepEqual(r.purged.sort(),[warn.id,due.id].sort());
 assert.equal(await snapshot(),before);
});

test('le script : à blanc par défaut, argument inconnu refusé', async()=>{
 await reset(); const old=await account(3000); const before=await snapshot();
 const script=path.join(root,'scripts/accounts/purge.mjs');
 const out=execFileSync(process.execPath,[script],{env:{...process.env,...env,SITE_DATABASE_URL:testUrl.href},encoding:'utf8'});
 assert.match(out,/a_blanc/); assert.ok(out.includes(old.id)); assert.doesNotMatch(out,/@example\.invalid/);
 assert.equal(await snapshot(),before);
 assert.throws(()=>execFileSync(process.execPath,[script,'--aplly'],{env:{...process.env,...env,SITE_DATABASE_URL:testUrl.href},stdio:'pipe'}));
});
