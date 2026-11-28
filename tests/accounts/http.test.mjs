import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
const ROOT=path.resolve(import.meta.dirname,'../..');
const PORT=3378, BASE=`http://127.0.0.1:${PORT}`;
async function withServer(env, fn) {
 try {await fetch(BASE,{signal:AbortSignal.timeout(500)}); throw Error('port occupé');}catch(e){if(e.message==='port occupé')throw e;}
 const logs=[];
 const child=spawn(process.execPath,[path.join(ROOT,'node_modules/next/dist/bin/next'),'start','-H','127.0.0.1','-p',String(PORT)],{cwd:ROOT,env:{PATH:process.env.PATH,HOME:process.env.HOME,NEXT_TELEMETRY_DISABLED:'1',SITE_DATABASE_URL:'postgres://prodes_site:local-dev-only@localhost:54318/prodes_site_accounts_http_test',SITE_CATALOG_SOURCE:'fixture',SITE_CATALOG_FIXTURE:'F_SELL_WINDOWS/snapshot_s7.json',SITE_NOW_UTC:'2026-10-20T09:00:00Z',...env},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',d=>logs.push(String(d))); child.stderr.on('data',d=>logs.push(String(d)));
 try { let ready=false;for(let i=0;i<200;i++){if(child.exitCode!==null)throw Error(logs.join(''));try{await fetch(BASE+'/compte',{signal:AbortSignal.timeout(500)});ready=true;break;}catch{await delay(100);}}assert.ok(ready,'serveur prêt');await fn();}
 finally {if(child.exitCode===null){const done=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await done;}}
}
test('Next réel : arrêt total et liens masqués ; demandes / suivi préservés',async()=>{
 await withServer({},async()=>{
  for(const p of ['/compte','/compte/connexion','/compte/inscription','/compte/confirmation','/api/compte/session','/api/compte/login','/api/compte/interne/get-session'])assert.equal((await fetch(BASE+p)).status,404,p);
  const home=await fetch(BASE);const html=await home.text();assert.equal(home.status,200);assert.ok(!html.includes('href="/compte"'));assert.ok(html.includes('/devis'));
  assert.equal((await fetch(BASE+'/recu')).status,200);
  const receipt=await fetch(BASE+'/api/site/receipt',{method:'POST',headers:{origin:BASE,'content-type':'application/json'},body:'{}'});assert.notEqual(receipt.status,404);
 });
});
test('Next réel : pages et lien actifs, CSRF, CSP Turnstile limitée au domaine du défi',async()=>{
 await withServer({SITE_ACCOUNTS_ENABLED:'1',SITE_PUBLIC_ORIGIN:BASE,SITE_ACCOUNTS_SECRET:'factice-pour-recette-http-0123456789',SITE_TURNSTILE_SITE_KEY:'publique-fictive',SITE_TURNSTILE_SECRET_KEY:'secrete-fictive'},async()=>{
  for(const p of ['/compte','/compte/inscription','/compte/acces-perdu','/compte/confirmation','/compte/nouveau-mot-de-passe']){
   const r=await fetch(BASE+p);assert.equal(r.status,200,p);assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(r.headers.get('x-frame-options'),'DENY');assert.equal(r.headers.get('referrer-policy'),'no-referrer');
   const csp=r.headers.get('content-security-policy');assert.match(csp,/script-src[^;]*https:\/\/challenges\.cloudflare\.com/);assert.match(csp,/frame-src[^;]*https:\/\/challenges\.cloudflare\.com/);assert.ok(!csp.includes('*.cloudflare.com'));assert.match(csp,/frame-ancestors 'none'/);
  }
  assert.ok((await (await fetch(BASE)).text()).includes('href="/compte"'));
  // La configuration de base manque ici exprès : le refus ne doit pas faire tomber le serveur.
  const foreign=await fetch(BASE+'/api/compte/login',{method:'POST',headers:{origin:'https://foreign.example.invalid','content-type':'application/json'},body:'{}'});assert.equal(foreign.status,403);
 });
});
