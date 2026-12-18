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
const { purgeInactiveAccounts, recordConfirmationDelivery }=require('../../.accounts-build/lib/site-accounts/purge.js');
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
// Aucun transport réel n'existe dans le site : les essais en injectent un, explicitement. Sans lui, rien n'est écrit ni effacé.
const sent=[];
let clock=NOW;
const fake={send:async message=>{sent.push(message);return clock;}};
const run=(now,{apply=true,over={},transport=fake}={})=>{clock=now;return purgeInactiveAccounts(pool,{...env,...over},{now,apply,transport});};
const reset=async()=>{sent.length=0;await pool.query('DELETE FROM site_account_user');};

test('réglages : purge, effacement ou comptes éteints → rien n’est fait', async()=>{
 await reset(); const old=await account(2000); const before=await snapshot();
 for(const over of [{SITE_ACCOUNT_PURGE_ENABLED:''},{SITE_ACCOUNT_PURGE_ENABLED:undefined},{SITE_ACCOUNT_ERASURE_ENABLED:''},{SITE_ACCOUNTS_ENABLED:''}]){
  const r=await run(NOW,{over}); assert.equal(r.state,'eteint'); assert.deepEqual([r.warned,r.purged],[[],[]]);
 }
 assert.equal(await snapshot(),before); assert.equal(await exists(old.id),true); assert.equal(sent.length,0);
});

test('P1 — sans envoi réel (mode fichier compris), même allumé et avec --apply : essai à blanc, rien d’écrit, aucun effacement possible', async()=>{
 await reset(); const old=await account(3000), warned=await account(1095-30);
 const before=await snapshot();
 for(const mode of ['fichier','garde']){
  const r=await run(NOW,{transport:null,over:{SITE_ACK_MAIL_MODE:mode}});
  assert.equal(r.state,'sans_envoi_reel'); assert.deepEqual(r.purged,[]); assert.deepEqual(r.warned.sort(),[old.id,warned.id].sort());
 }
 assert.equal(await snapshot(),before);
 await run(NOW); // préavis réellement envoyés par le transport injecté
 const later30=await run(later(400),{transport:null});
 assert.deepEqual(later30.purged,[]); assert.deepEqual([await exists(old.id),await exists(warned.id)],[true,true],'même avec une preuve d’envoi, sans transport : jamais');
});

test('compte actif, ou à 31 jours de l’échéance : rien ; à 30 jours : un préavis envoyé ; à 29 jours : pas de second', async()=>{
 await reset();
 const active=await account(10), j31=await account(1095-31), j30=await account(1095-30);
 const first=await run(NOW);
 assert.deepEqual(first.warned,[j30.id]); assert.deepEqual(first.purged,[]);
 assert.deepEqual([(await mails(active.id)).length,(await mails(j31.id)).length],[0,0]);
 assert.equal(sent.length,1); assert.equal(sent[0].to,j30.email);
 assert.match(sent[0].body,/sera supprimé le 14\/04\/2030 faute d’activité/); assert.match(sent[0].body,/Connectez-vous/);
 const proof=(await pool.query('SELECT delivered_at FROM site_account_purge_notice WHERE user_id=$1',[j30.id])).rows[0];
 assert.equal(proof.delivered_at.toISOString(),NOW.toISOString(),'la preuve est l’heure rendue par le transport');
 const again=await run(later(1));
 assert.deepEqual(again.warned,[j31.id],'le compte à J-31 arrive à son tour');
 assert.equal((await mails(j30.id)).length,1,'jamais deux préavis pour la même échéance');
});

test('une demande récente, rattachée ou de la même adresse confirmée, compte comme une activité', async()=>{
 await reset();
 const byMail=await account(2000), linked=await account(2000), idle=await account(2000);
 await quote(byMail.email,ago(100));
 const ref=await quote('autre-adresse@example.invalid',ago(100));
 await pool.query("INSERT INTO site_account_request(user_id,kind,request_ref) VALUES($1,'quote_request',$2)",[linked.id,ref]);
 assert.deepEqual((await run(NOW)).warned,[idle.id]);
});

/** Une inscription jamais confirmée, faite `age` jours avant NOW ; lien de confirmation réellement envoyé `linkAge` jours avant NOW (`null` : jamais). */
async function unconfirmed(age,{linkAge=age}={}){
 const who=await account(age,{verified:false});
 await pool.query('UPDATE site_account_user SET "lastLoginAt"=NULL WHERE id=$1',[who.id]);
 if(linkAge!==null) await recordConfirmationDelivery(pool,who.id,ago(linkAge));
 return who;
}

test('jamais confirmée : à 29 jours rien ; à 31 jours effacée par le chemin existant, sans préavis et sans aucun e-mail', async t=>{
 await reset(); const young=await unconfirmed(29), old=await unconfirmed(31), asGuest=await quote(old.email,ago(10));
 const logged=[]; for(const level of ['log','warn','error','info']) t.mock.method(console,level,(...a)=>logged.push(a.join(' ')));
 const files=(await readdir(dir)).length;
 const r=await run(NOW);
 assert.deepEqual([r.unconfirmed,r.warned,r.purged,r.failed],[[old.id],[],[],[]]);
 assert.deepEqual([await exists(young.id),await exists(old.id)],[true,false]);
 assert.equal(sent.length,0); assert.equal((await readdir(dir)).length,files);
 assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_erasure_notice')).rows[0].n,0,'aucune adresse gardée : rien ne sera écrit à l’accusé');
 assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_erasure WHERE requested_at > now() - interval \'1 minute\' AND cardinality(request_refs)=0')).rows[0].n,0,'compte sans demande : aucun ordre pour la Factory');
 assert.equal((await pool.query('SELECT coordinates_erased_at FROM site_quote_request WHERE quote_ref=$1',[asGuest])).rows[0].coordinates_erased_at,null,'une demande faite sans compte avec la même adresse n’est pas touchée');
 assert.doesNotMatch(logged.join('\n')+JSON.stringify(r),/@example\.invalid|Personne fictive/);
 assert.deepEqual((await run(later(2))).unconfirmed,[young.id],'à 31 jours à son tour, avec un transport aussi');
});

test('sans envoi réel de confirmation : allumée et avec --apply, rien n’est effacé à J+31 ; le journal le dit', async t=>{
 await reset(); const old=await unconfirmed(31); const before=await snapshot();
 const logged=[]; for(const level of ['log','warn','error','info']) t.mock.method(console,level,(...a)=>logged.push(a.join(' ')));
 for(const mode of ['fichier','garde']){
  const r=await run(NOW,{transport:null,over:{SITE_ACK_MAIL_MODE:mode}});
  assert.deepEqual([r.state,r.unconfirmed],['sans_envoi_reel',[]]);
 }
 assert.equal(await snapshot(),before); assert.equal(await exists(old.id),true);
 assert.match(logged.join('\n'),/effacement des inscriptions non confirmées impossible : aucun envoi réel de confirmation/);
 assert.doesNotMatch(logged.join('\n'),/@example\.invalid|Personne fictive/);
 const dry=await run(NOW,{apply:false,transport:null}); assert.deepEqual(dry.unconfirmed,[old.id],'l’essai à blanc liste');
});

test('sans preuve d’envoi du lien pour CETTE inscription : jamais effacée, même très ancienne ; la preuve doit avoir 30 jours', async()=>{
 await reset();
 const noLink=await unconfirmed(3000,{linkAge:null}), recent=await unconfirmed(3000,{linkAge:29}), due=await unconfirmed(3000,{linkAge:31});
 assert.deepEqual((await run(NOW,{apply:false})).unconfirmed,[due.id],'l’essai à blanc ne liste que ce qui serait effacé');
 assert.deepEqual((await run(NOW)).unconfirmed,[due.id]);
 assert.deepEqual([await exists(noLink.id),await exists(recent.id),await exists(due.id)],[true,true,false]);
 assert.deepEqual((await run(later(400))).unconfirmed,[recent.id]); assert.equal(await exists(noLink.id),true);
});

test('preuve d’envoi du lien : la première heure reste ; une heure non valable est refusée ; elle part avec le compte', async()=>{
 await reset(); const who=await unconfirmed(100,{linkAge:null});
 await assert.rejects(recordConfirmationDelivery(pool,who.id,new Date('pas une date')));
 await recordConfirmationDelivery(pool,who.id,ago(50)); await recordConfirmationDelivery(pool,who.id,ago(1));
 const rows=()=>pool.query('SELECT delivered_at FROM site_account_confirm_delivery WHERE user_id=$1',[who.id]);
 assert.deepEqual((await rows()).rows.map(r=>r.delivered_at.toISOString()),[ago(50).toISOString()]);
 await run(NOW); assert.equal((await rows()).rowCount,0);
});

test('confirmée à J+10 : jamais effacée par cette règle', async()=>{
 await reset(); const who=await unconfirmed(10);
 await pool.query('UPDATE site_account_user SET "emailVerified"=true WHERE id=$1',[who.id]);
 for(const now of [later(21),later(200)]) assert.deepEqual((await run(now)).unconfirmed,[]);
 assert.equal(await exists(who.id),true);
});

test('jamais confirmée : éteint ou à blanc, rien n’est effacé ; l’essai à blanc la liste', async()=>{
 await reset(); const who=await unconfirmed(400); const before=await snapshot();
 assert.deepEqual((await run(NOW,{over:{SITE_ACCOUNT_PURGE_ENABLED:''}})).unconfirmed,[]);
 const dry=await run(NOW,{apply:false,transport:null});
 assert.deepEqual([dry.state,dry.unconfirmed],['a_blanc',[who.id]]);
 assert.equal(await snapshot(),before); assert.equal(await exists(who.id),true);
});

test('envoi en échec ou sans heure valable : aucune preuve, aucun effacement ; l’envoi est repris au passage suivant', async()=>{
 await reset(); const who=await account(3000);
 for(const transport of [{send:async()=>{throw new Error('panne inventée');}},{send:async()=>undefined},{send:async()=>new Date('pas une date')}]){
  const r=await run(NOW,{transport}); assert.deepEqual([r.warned,r.purged,r.failed],[[],[],[who.id]]);
 }
 const r=await run(later(40));
 assert.deepEqual([r.warned,r.purged],[[who.id],[]],'40 jours après des échecs : on prévient, on n’efface pas');
 assert.equal(await exists(who.id),true);
 assert.deepEqual((await run(later(69))).purged,[]); assert.deepEqual((await run(later(70))).purged,[who.id]);
});

test('J0 après préavis envoyé : effacé par le chemin existant — ordre pour la Factory, coordonnées et préavis retirés, journal sans donnée personnelle', async t=>{
 await reset(); const old=await account(1095-30);
 const ref=await quote(old.email,ago(1095));
 await run(NOW); const [mail]=await mails(old.id);
 assert.deepEqual((await run(later(29))).purged,[]);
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

test('essai à blanc avec un transport : mêmes listes, rien d’écrit ni d’envoyé', async()=>{
 await reset(); const warn=await account(1095-30);
 const due=await account(1095-30); await run(NOW);
 const fresh=await account(1095-30); const before=await snapshot(); sent.length=0;
 const r=await run(later(30),{apply:false});
 assert.equal(r.state,'a_blanc'); assert.deepEqual(r.warned,[fresh.id]); assert.deepEqual(r.purged.sort(),[warn.id,due.id].sort());
 assert.equal(await snapshot(),before); assert.equal(sent.length,0);
});

test('le script n’a aucun transport : à blanc par défaut, et --apply n’écrit ni n’efface rien ; argument inconnu refusé', async()=>{
 await reset(); const old=await account(3000); const before=await snapshot();
 const script=path.join(root,'scripts/accounts/purge.mjs');
 const call=args=>execFileSync(process.execPath,[script,...args],{env:{...process.env,...env,SITE_DATABASE_URL:testUrl.href},encoding:'utf8',stdio:'pipe'});
 assert.match(call([]),/a_blanc/);
 const out=call(['--apply']);
 assert.match(out,/sans_envoi_reel/); assert.match(out,/rien n’est écrit ni effacé/); assert.ok(out.includes(old.id)); assert.doesNotMatch(out,/@example\.invalid/);
 assert.equal(await snapshot(),before); assert.equal(await exists(old.id),true);
 const never=await unconfirmed(3000);
 assert.ok((await (async()=>call([]))()).includes(never.id)); assert.equal(await exists(never.id),true,'à blanc par défaut');
 const applied=call(['--apply']);
 assert.match(applied,/jamais confirmés[^\n]*: 0/);
 assert.deepEqual([await exists(never.id),await exists(old.id)],[true,true],'le script n’a aucun transport : rien n’est effacé');
 assert.throws(()=>call(['--aplly']));
});
