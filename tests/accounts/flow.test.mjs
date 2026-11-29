import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { mkdtemp, readdir, readFile, stat, rm, chmod } from 'node:fs/promises';
import path from 'node:path';
import { migrate } from '../../scripts/db/migrate.mjs';
const require=createRequire(import.meta.url);
const { createAccountService }=require('../../.accounts-build/lib/site-accounts/http.js');
const { resetAccountLimits }=require('../../.accounts-build/lib/site-ratelimit/accounts.js');
const baseUrl=process.env.SITE_TEST_DATABASE_URL;
assert.ok(baseUrl && /^prodes_site_[a-z0-9_]*_test$/.test(new URL(baseUrl).pathname.slice(1)), 'base dédiée requise, terminée par _test');
const dbName=`prodes_site_accounts_flow_${process.pid}_${randomUUID().replaceAll('-', '').slice(0,12)}_test`;
const testUrl=new URL(baseUrl); testUrl.pathname=`/${dbName}`;
const url=testUrl.href;
const adminUrl=new URL(url); adminUrl.pathname='/postgres'; adminUrl.username='postgres'; adminUrl.password='';
const admin=new pg.Client({connectionString:adminUrl.href});
let pool, service, created=false;
const env={SITE_ACCOUNTS_ENABLED:'1',SITE_ACCOUNTS_SECRET:'uniquement-factice-pour-tests-0123456789',SITE_PUBLIC_ORIGIN:'http://localhost:3377'};
before(async()=>{await admin.connect(); await admin.query(`CREATE DATABASE "${dbName}" OWNER prodes_site`); created=true; pool=new pg.Pool({connectionString:url,max:10}); await migrate(url,()=>{}); service=createAccountService(pool,env);});
after(async()=>{if(pool) await pool.end(); if(created) await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`); await admin.end();});
const input={name:'Camille Exemple', email:'camille@example.invalid',password:'Une phrase fictive assez longue 123!',phone:'0100000000',customerType:'collectivite'};
let jar=new Map();
async function call(action,body={},cookies=jar,headers={}) {
 const method=action==='session'?'GET':'POST';
 const req=new Request(`${env.SITE_PUBLIC_ORIGIN}/api/compte/${action}`,{method, headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'application/json',cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join('; '),...headers}, ...(method==='POST'?{body:JSON.stringify(body)}:{})});
 const r=await service.handle(req);
 for(const c of r.headers.getSetCookie()){const pair=c.split(';')[0]; const i=pair.indexOf('='); if(pair.slice(i+1)) cookies.set(pair.slice(0,i),pair.slice(i+1));else cookies.delete(pair.slice(0,i));}
 return {status:r.status,body:await r.json(),headers:r.headers};
}
async function link(kind){ const r=await pool.query('SELECT body FROM site_account_mail WHERE kind=$1 ORDER BY created_at DESC LIMIT 1',[kind]); return /#token=([^\s]+)/.exec(r.rows[0].body)[1]; }
const pauseLimits=()=>resetAccountLimits();
test('parcours réel PostgreSQL : confirmation atomique, sessions, récupération et deuxième preuve',async t=>{
 t.beforeEach(()=>resetAccountLimits());
 await t.test('migration 028 conforme aux tables et champs du schéma BetterAuth figé',async()=>{
   const { getAuthTables }=require('better-auth/db');
   const { createAccountAuth }=require('../../.accounts-build/lib/site-accounts/auth.js');
   for(const [name,table] of Object.entries(getAuthTables(createAccountAuth(pool,env).options))){
    const columns=(await pool.query("SELECT column_name,is_nullable,data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=$1",[table.modelName||name])).rows;
    assert.ok(columns.find(c=>c.column_name==='id'));
    for(const [name,field] of Object.entries(table.fields)){
     const c=columns.find(c=>c.column_name===(field.fieldName||name));assert.ok(c,`${table.modelName}.${name}`);
     if(field.required)assert.equal(c.is_nullable,'NO',`${table.modelName}.${name}`);
     if(field.type==='date')assert.equal(c.data_type,'timestamp with time zone');
    }
   }
 });
 await t.test('arrêt : 404 avant configuration et toute lecture du corps',async()=>{const disabled=createAccountService(null,{});const r=await disabled.handle(new Request('http://localhost/api/compte/register',{method:'POST',body:'invalide'}));assert.equal(r.status,404);});
 await t.test('CSRF, type et routes implicites refusés',async()=>{assert.equal((await call('register',input,jar,{origin:'https://foreign.example.invalid'})).status,403);assert.equal((await call('register',input,jar,{'content-type':'text/plain'})).status,415);assert.equal((await call('register',input,jar,{'sec-fetch-site':'cross-site'})).status,403);assert.equal((await call('interne/sign-up/email',input)).status,404);});
 await t.test('inscription et réponses indistinctes : même code/corps, délai plancher',async()=>{
   const first=await call('register',input);assert.equal(first.status,202);assert.equal(first.body.message,'Si cette adresse peut ouvrir un compte, nous venons de vous écrire. Ouvrez le message pour confirmer votre adresse.');const start=Date.now();const duplicate=await call('register',input);assert.deepEqual(duplicate.body,first.body);assert.equal(duplicate.status,first.status);assert.ok(Date.now()-start>=700);
   assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_user')).rows[0].n,1);
   const stored=(await pool.query('SELECT password FROM site_account_credential')).rows[0].password;assert.notEqual(stored,input.password);assert.match(stored,/:/);
 });
 await t.test('non confirmé : même refus que mauvais mot de passe et compte absent',async()=>{pauseLimits();const a=await call('login',input);const b=await call('login',{...input,password:'mot-de-passe-faux'});const c=await call('login',{...input,email:'absent@example.invalid'});assert.equal(a.status,401);assert.deepEqual(a.body,b.body);assert.deepEqual(b.body,c.body);assert.equal((await call('session')).body.user,null);});
 await t.test('redemande : deux clés exigent un jeton valide avant tout message ; sans clé elle fonctionne',async()=>{
   const { checkTurnstile }=require('../../.accounts-build/lib/site-accounts/turnstile.js');
   const keyed={...env,SITE_TURNSTILE_SITE_KEY:'publique-fictive',SITE_TURNSTILE_SECRET_KEY:'secrete-fictive'};
   const count=async()=>(await pool.query("SELECT count(*)::int n FROM site_account_mail WHERE kind='confirm'")).rows[0].n;
   const before=await count();
   const keyedService=createAccountService(pool,keyed,(e,token,action)=>checkTurnstile(e,token,action,async()=>Response.json({success:token==='valide-fictif',hostname:'localhost',action:'signup'})));
   const resend=turnstileToken=>keyedService.handle(new Request(env.SITE_PUBLIC_ORIGIN+'/api/compte/resend-confirm',{method:'POST',headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'application/json'},body:JSON.stringify({email:input.email,turnstileToken})}));
   for(const token of [undefined,'invalide-fictif']) {
     assert.equal((await resend(token)).status,503);
     assert.equal(await count(),before);
   }
   assert.equal((await resend('valide-fictif')).status,202);
   assert.equal(await count(),before+1);
   assert.equal((await call('resend-confirm',{email:input.email})).status,202);
   assert.equal(await count(),before+2);
 });
 await t.test('confirmation périmée, remplacée puis consommée en parallèle et rejouée',async()=>{
   const old=await link('confirm');await pool.query("UPDATE site_account_link SET expires_at=now()-interval '1 second'");assert.equal((await call('confirm',{token:old})).status,400);
   await call('resend-confirm',input); const fresh=await link('confirm');assert.notEqual(old,fresh);assert.equal((await call('confirm',{token:old})).status,400);
   const answers=await Promise.all([call('confirm',{token:fresh}),call('confirm',{token:fresh})]);assert.deepEqual(answers.map(x=>x.status).sort(),[200,400]);assert.equal((await call('confirm',{token:fresh})).status,400);
 });
 await t.test('connexion, cookie HttpOnly Lax local, aucune preuve dans JSON, date et déconnexion',async()=>{pauseLimits();const r=await call('login',input);assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly/i);assert.match(r.headers.get('set-cookie'),/SameSite=Lax/i);assert.ok(!('token' in r.body));assert.equal((await call('session')).body.user.email,input.email);assert.ok((await pool.query('SELECT "lastLoginAt" FROM site_account_user')).rows[0].lastLoginAt);await call('logout');assert.equal((await call('session')).body.user,null);await call('login',input);});
 let backup, backups;
 await t.test('TOTP : activation à confirmer puis code application, codes de secours chiffrés',async()=>{
   const setup=await call('two-factor/enable',{password:input.password});assert.equal(setup.status,200);assert.match(setup.body.totpQr,/^data:image\/svg\+xml;base64,/);assert.match(Buffer.from(setup.body.totpQr.split(',')[1],'base64').toString(),/^<svg [^>]*viewBox/);assert.equal(setup.body.backupCodes.length,10);backups=setup.body.backupCodes;backup=backups[0];
   const { createOTP }=await import('@better-auth/utils/otp');const secret=new URL(setup.body.totpURI).searchParams.get('secret');
   // URI base32 -> bytes, puis secret UTF-8 original du plugin.
   const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits='';for(const c of secret.replace(/=/g,'')) bits+=alphabet.indexOf(c).toString(2).padStart(5,'0');const bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));
   const otp=await createOTP(Buffer.from(bytes).toString(),{digits:6,period:30}).totp();
   const verified=await call('two-factor/verify-totp',{code:otp});assert.equal(verified.status,200);assert.equal((await call('session')).body.user.twoFactorEnabled,true);
   assert.ok(!(await pool.query('SELECT "backupCodes" FROM site_account_two_factor')).rows[0].backupCodes.includes(backup));
   assert.equal((await pool.query("SELECT count(*)::int n FROM site_account_mail WHERE kind='two_factor_changed'")).rows[0].n,1);
 });
 await t.test('téléphone perdu : secours unique ; le mot de passe seul ne crée aucune session',async()=>{
   await call('logout');pauseLimits();const r=await call('login',input);assert.equal(r.body.twoFactorRedirect,true);assert.equal((await call('session')).body.user,null);
   assert.equal((await call('two-factor/verify-backup-code',{code:'secours-faux'})).status,401);
   assert.equal((await call('two-factor/verify-backup-code',{code:backup})).status,200);assert.equal((await call('session')).body.user.email,input.email);
   await call('logout');await call('login',input);assert.equal((await call('two-factor/verify-backup-code',{code:backup})).status,401);
 });
 await t.test('accès perdu : aucun compte révélé, nouveau lien annule ancien, révocation et concurrence',async()=>{
   pauseLimits();await call('two-factor/verify-backup-code',{code:backups[1]});assert.ok((await call('session')).body.user);
   const secondJar=new Map();await call('login',input,secondJar);await call('two-factor/verify-backup-code',{code:backups[2]},secondJar);
   const pendingJar=new Map();await call('login',input,pendingJar);
   assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_session')).rows[0].n,2);
   pauseLimits();const a=await call('request-reset',input);const old=await link('reset');await pool.query("UPDATE site_account_link SET expires_at=now()-interval '1 second' WHERE purpose='reset'");assert.equal((await call('reset',{token:old,newPassword:'Phrase fictive pour expiration 123!'})).status,400);const b=await call('request-reset',{email:'absent@example.invalid'});assert.deepEqual(a.body,b.body);assert.equal(a.status,b.status);
   await call('request-reset',input);const fresh=await link('reset');const newPassword='Une nouvelle phrase fictive très longue 456!';assert.equal((await call('reset',{token:old,newPassword})).status,400);
   const rs=await Promise.all([call('reset',{token:fresh,newPassword}),call('reset',{token:fresh,newPassword})]);assert.deepEqual(rs.map(x=>x.status).sort(),[200,400]);
   assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_session')).rows[0].n,0);assert.equal((await call('session')).body.user,null);assert.equal((await call('session',{},secondJar)).body.user,null);assert.equal((await call('reset',{token:fresh,newPassword})).status,400);
   assert.equal((await call('two-factor/verify-backup-code',{code:backups[3]},pendingJar)).status,401);
 });
 await t.test('aucun quota d’identité partagé par les visiteurs anonymes ; logout reste disponible',async()=>{
   const { accountLimit }=require('../../.accounts-build/lib/site-ratelimit/accounts.js');
   for(let i=1;i<=6;i++) assert.equal(accountLimit(new Headers({'x-forwarded-for':`203.0.113.${i}`}), 'two-factor/verify-totp', '', {SITE_TRUSTED_PROXY_HOPS:'1'},1000),null);
   for(let i=0;i<25;i++) await call('confirm',{token:'faux-lien-assez-long-pour-test'});
   assert.equal((await call('logout')).status,200);
 });
 await t.test('champ piège, limites réelles et corps borné avant toute création',async()=>{
   const count=async()=>Number((await pool.query('SELECT count(*) FROM site_account_user')).rows[0].count);
   const n=await count();assert.equal((await call('register',{...input,email:'piege@example.invalid',website:'robot'})).status,202);assert.equal(await count(),n);
   for(let i=0;i<5;i++) assert.equal((await call('request-reset',{email:'limite@example.invalid'})).status,202);
   const limited=await call('request-reset',{email:'limite@example.invalid'});assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('retry-after'))>0);
   pauseLimits();assert.equal((await call('register',{...input,name:'x'.repeat(20000)})).status,413);
 });
 await t.test('Turnstile refus ou panne : 503 sans écriture ; succès contrôlé côté serveur',async()=>{
   const { checkTurnstile }=require('../../.accounts-build/lib/site-accounts/turnstile.js');
   const keyed={...env,SITE_TURNSTILE_SITE_KEY:'publique-fictive',SITE_TURNSTILE_SECRET_KEY:'secrete-fictive'};
   const before=(await pool.query('SELECT count(*)::int n FROM site_account_user')).rows[0].n;
   for(const failure of ['refus','panne']){
    const keyedService=createAccountService(pool,keyed,(e,t,a)=>checkTurnstile(e,t,a,async()=>{if(failure==='panne')throw Error('panne');return Response.json({success:false});}));
    const r=await keyedService.handle(new Request(env.SITE_PUBLIC_ORIGIN+'/api/compte/register',{method:'POST',headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'application/json'},body:JSON.stringify({...input,email:'turnstile@example.invalid',turnstileToken:'defi-fictif'})}));assert.equal(r.status,503);
   }
   assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_user')).rows[0].n,before);
 });
 await t.test('message fichier privé et aucun oracle si écriture impossible ; SMTP refusé partout',async()=>{
   const dir=await mkdtemp(path.join(tmpdir(),'accounts-mail-'));
   const { accountMail }=require('../../.accounts-build/lib/site-accounts/mail.js');
   const u=(await pool.query('SELECT id,email FROM site_account_user LIMIT 1')).rows[0];
   try {
    await accountMail(pool,{...env,SITE_ACK_MAIL_MODE:'fichier',SITE_ACK_MAIL_DIR:dir},u,'confirm');
    const files=await readdir(dir);assert.equal(files.length,1);assert.equal((await stat(path.join(dir,files[0]))).mode&0o777,0o600);
    const eml=await readFile(path.join(dir,files[0]),'utf8');assert.match(eml,/Content-Transfer-Encoding: base64/);assert.match(Buffer.from(eml.split('\r\n\r\n')[1].replace(/\s/g,''),'base64').toString(),/#token=/);
    const fileService=createAccountService(pool,{...env,SITE_ACK_MAIL_MODE:'fichier',SITE_ACK_MAIL_DIR:dir});
    await chmod(dir,0o500);
    const send=async(email)=>{const r=await fileService.handle(new Request(env.SITE_PUBLIC_ORIGIN+'/api/compte/request-reset',{method:'POST',headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'application/json'},body:JSON.stringify({email})}));return [r.status,await r.json()];};
    assert.deepEqual(await send(input.email),await send('absent-fichier@example.invalid'));
    const smtp=createAccountService(pool,{...env,SITE_ACK_MAIL_MODE:'smtp'});
    assert.equal((await smtp.handle(new Request(env.SITE_PUBLIC_ORIGIN+'/api/compte/session'))).status,503);
   }finally{await chmod(dir,0o700);await rm(dir,{recursive:true});}
 });
 await t.test('cookie Secure hors local ; sessions inactives refusées ; 10 resets concurrents sans attente circulaire',async()=>{
   const secureService=createAccountService(pool,{...env,SITE_PUBLIC_ORIGIN:'https://shop.example.invalid'});
   const r=await secureService.handle(new Request('https://shop.example.invalid/api/compte/login',{method:'POST',headers:{origin:'https://shop.example.invalid','content-type':'application/json'},body:JSON.stringify({...input,password:'Une nouvelle phrase fictive très longue 456!'})}));
   assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/; Secure/i);
   await call('login',{...input,password:'Une nouvelle phrase fictive très longue 456!'});await call('two-factor/verify-backup-code',{code:backups[4]});
   await pool.query('UPDATE site_account_session SET "lastSeenAt"=now()-interval \'2 days\'');assert.equal((await call('session')).body.user,null);
   pauseLimits();await call('request-reset',input);const token=await link('reset');
   const other={...input,email:'alex-pool@example.invalid',name:'Alex Exemple'};await call('register',other);await call('request-reset',other);const otherToken=await link('reset');
   const results=await Promise.race([Promise.all(Array.from({length:10},(_,i)=>call('reset',{token:i<5?token:otherToken,newPassword:'Troisième phrase de passe inventée 789!'}))),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('pool bloqué')),10000);timer.unref();})]);
   assert.equal(results.filter(r=>r.status===200).length,2);assert.ok(results.every(r=>[200,400,429].includes(r.status)));
 });

});
