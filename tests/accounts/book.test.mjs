// Cercle C, PR 4 : carnet du compte. Personnes, adresses et demandes entièrement inventées, sous example.invalid.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../../scripts/db/migrate.mjs';
const require=createRequire(import.meta.url);
const { createAccountService }=require('../../.accounts-build/lib/site-accounts/http.js');
const { resetAccountLimits }=require('../../.accounts-build/lib/site-ratelimit/accounts.js');
const { prefill }=require('../../.accounts-build/lib/site-accounts/prefill.js');
const baseUrl=process.env.SITE_TEST_DATABASE_URL;
assert.ok(baseUrl && /^prodes_site_[a-z0-9_]*_test$/.test(new URL(baseUrl).pathname.slice(1)), 'base dédiée requise, terminée par _test');
const dbName=`prodes_site_accounts_book_${process.pid}_${randomUUID().replaceAll('-', '').slice(0,12)}_test`;
const testUrl=new URL(baseUrl); testUrl.pathname=`/${dbName}`;
const adminUrl=new URL(testUrl.href); adminUrl.pathname='/postgres'; adminUrl.username='postgres'; adminUrl.password='';
const admin=new pg.Client({connectionString:adminUrl.href});
const env={SITE_ACCOUNTS_ENABLED:'1',SITE_ACCOUNT_BOOK_ENABLED:'1',SITE_ACCOUNTS_SECRET:'uniquement-factice-pour-tests-0123456789',SITE_PUBLIC_ORIGIN:'http://localhost:3377'};
let pool, service, created=false;
before(async()=>{await admin.connect(); await admin.query(`CREATE DATABASE "${dbName}" OWNER prodes_site`); created=true; pool=new pg.Pool({connectionString:testUrl.href,max:10}); await migrate(testUrl.href,()=>{}); service=createAccountService(pool,env);});
after(async()=>{if(pool) await pool.end(); if(created) await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`); await admin.end();});

function jar(){return new Map();}
async function call(action,{method='POST',body={},cookies=jar(),svc=service,origin=env.SITE_PUBLIC_ORIGIN}={}){
 const req=new Request(`${env.SITE_PUBLIC_ORIGIN}/api/compte/${action}`,{method,headers:{origin,'content-type':'application/json',cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join('; ')},...(method==='POST'?{body:JSON.stringify(body)}:{})});
 const r=await svc.handle(req);
 for(const c of r.headers.getSetCookie()){const pair=c.split(';')[0];const i=pair.indexOf('=');if(pair.slice(i+1))cookies.set(pair.slice(0,i),pair.slice(i+1));else cookies.delete(pair.slice(0,i));}
 return {status:r.status,headers:r.headers,body:(r.headers.get('content-type')??'').includes('json')?await r.json():null};
}
const get=(action,cookies,svc)=>call(action,{method:'GET',cookies,svc});
const post=(action,body,cookies,opts={})=>{resetAccountLimits();return call(action,{body,cookies,...opts});};
async function confirmLink(email){const r=await pool.query("SELECT m.body FROM site_account_mail m JOIN site_account_user u ON u.id=m.user_id WHERE m.kind='confirm' AND u.email=$1 ORDER BY m.created_at DESC LIMIT 1",[email]);return /#token=([^\s]+)/.exec(r.rows[0].body)[1];}
const password='Une phrase fictive assez longue 123!';
async function account(email){
 resetAccountLimits(); assert.equal((await call('register',{body:{name:'Personne fictive',email,password,phone:'0100000000',customerType:'collectivite'}})).status,202);
 resetAccountLimits(); assert.equal((await call('confirm',{body:{token:await confirmLink(email)}})).status,200);
 resetAccountLimits(); const cookies=jar(); assert.equal((await call('login',{body:{email,password},cookies})).status,200); return cookies;
}
const address=(n,kind='delivery')=>({kind,name:`Service fictif ${n}`,line1:`${n} rue de l’Exemple`,line2:'',postal_code:'00000',city:'Ville-Fictive'});

test('carnet du compte : coordonnées, adresses, cloisonnement, interrupteur et demandes déjà envoyées',async t=>{
 const alice='alice-carnet@example.invalid', bruno='bruno-carnet@example.invalid';
 let a, b;

 await t.test('coordonnées : lues de l’inscription, modifiées avec les règles de l’inscription',async()=>{
   a=await account(alice);
   const start=await get('carnet',a);
   assert.equal(start.status,200); assert.deepEqual(start.body.book,{profile:{name:'Personne fictive',email:alice,phone:'0100000000',customerType:'collectivite'},delivery:[],billing:null});
   const ok=await post('carnet/profil',{name:'  Alice Exemple ',phone:'01 00 00 00 01',customerType:'entreprise'},a);
   assert.equal(ok.status,200); assert.deepEqual(ok.body.book.profile,{name:'Alice Exemple',email:alice,phone:'01 00 00 00 01',customerType:'entreprise'});
   for(const bad of [{name:'',phone:'0100000000',customerType:'autres'},{name:'A',phone:'12',customerType:'autres'},{name:'A',phone:'0100000000',customerType:'inconnue'},{name:'A\u0007',phone:'0100000000',customerType:'autres'}])
     assert.equal((await post('carnet/profil',bad,a)).status,400,JSON.stringify(bad));
   assert.equal((await post('carnet/profil',{name:'Autre',phone:'0100000000',customerType:'autres',email:'pirate@example.invalid'},a)).body.book.profile.email,alice,'l’e-mail ne change pas ici');
 });

 await t.test('adresses : plusieurs livraisons, une seule facturation, contrôle des champs, 20 livraisons au plus',async()=>{
   const one=await post('carnet/adresses',address(1),a), two=await post('carnet/adresses',address(2),a);
   assert.equal(one.status,200); assert.deepEqual(two.body.book.delivery.map(x=>x.name),['Service fictif 1','Service fictif 2']);
   await post('carnet/adresses',address(10,'billing'),a);
   const billing=await post('carnet/adresses',address(11,'billing'),a);
   assert.equal(billing.body.book.billing.name,'Service fictif 11','la nouvelle facturation remplace l’ancienne');
   assert.equal((await pool.query("SELECT count(*)::int n FROM site_account_address WHERE kind='billing'")).rows[0].n,1);
   for(const bad of [{...address(3),city:''},{...address(3),kind:'autre'},{...address(3),postal_code:'0'.repeat(11)},{...address(3),name:'x'.repeat(121)}])
     assert.equal((await post('carnet/adresses',bad,a)).status,400,JSON.stringify(bad));
   for(let i=3;i<=20;i++) assert.equal((await post('carnet/adresses',address(i),a)).status,200);
   const full=await post('carnet/adresses',address(21),a);
   assert.equal(full.status,409); assert.match(full.body.message,/20 adresses/);
   const id=two.body.book.delivery[1].id;
   const edited=await post(`carnet/adresses/${id}`,{...address(2),city:'Autre-Ville-Fictive'},a);
   assert.equal(edited.body.book.delivery.find(x=>x.id===id).city,'Autre-Ville-Fictive');
   assert.equal((await post(`carnet/adresses/${id}`,{...address(2),line1:''},a)).status,400);
 });

 await t.test('deux personnes : l’adresse de l’autre est introuvable, en lecture comme en écriture',async()=>{
   b=await account(bruno);
   assert.deepEqual((await get('carnet',b)).body.book.delivery,[]);
   const aliceAddress=(await get('carnet',a)).body.book.delivery[0];
   const unknown=randomUUID();
   const foreignEdit=await post(`carnet/adresses/${aliceAddress.id}`,address(99),b), unknownEdit=await post(`carnet/adresses/${unknown}`,address(99),b);
   assert.equal(foreignEdit.status,404); assert.deepEqual(foreignEdit.body,unknownEdit.body,'adresse d’autrui = adresse inconnue');
   const foreignDelete=await post(`carnet/adresses/${aliceAddress.id}/supprimer`,{},b), unknownDelete=await post(`carnet/adresses/${unknown}/supprimer`,{},b);
   assert.equal(foreignDelete.status,404); assert.deepEqual(foreignDelete.body,unknownDelete.body);
   const still=(await get('carnet',a)).body.book.delivery[0];
   assert.deepEqual(still,aliceAddress,'l’adresse d’Alice est intacte');
   // Le vrai identifiant d'Alice, glissé par le navigateur de Bruno : seul le compte de la session change.
   const aliceId=(await pool.query('SELECT id FROM site_account_user WHERE email=$1',[alice])).rows[0].id;
   const before=(await get('carnet',a)).body.book;
   const injected={userId:aliceId,user_id:aliceId,id:aliceId};
   const mine=await post('carnet/profil',{name:'Bruno Exemple',phone:'0100000002',customerType:'autres',...injected},b);
   assert.equal(mine.status,200); assert.equal(mine.body.book.profile.name,'Bruno Exemple');
   const added=await post('carnet/adresses',{...address(77),...injected},b);
   assert.equal(added.status,200); assert.ok(added.body.book.delivery.some(x=>x.name==='Service fictif 77'),'ajoutée au carnet de Bruno');
   assert.deepEqual((await get('carnet',a)).body.book,before,'le carnet et les coordonnées d’Alice sont inchangés');
   assert.equal((await pool.query("SELECT count(*)::int n FROM site_account_address WHERE user_id=$1 AND name='Service fictif 77'",[aliceId])).rows[0].n,0);
 });

  // La copie des adresses dans une commande envoyée par le vrai parcours : tests/bc4/25_account_book_snapshot.test.mjs.

 await t.test('deux ajouts simultanés à 19 livraisons : un seul passe, le carnet en garde 20',async()=>{
   const id=(await pool.query('SELECT id FROM site_account_user WHERE email=$1',[bruno])).rows[0].id;
   const have=(await get('carnet',b)).body.book.delivery.length;
   for(let i=have;i<19;i++) assert.equal((await post('carnet/adresses',address(200+i),b)).status,200);
   // Chevauchement contrôlé : une transaction tient le compte ; les deux ajouts partent et attendent derrière elle.
   const holder=await pool.connect(); let both;
   try{
     await holder.query('BEGIN'); await holder.query('SELECT 1 FROM site_account_user WHERE id=$1 FOR UPDATE',[id]);
     resetAccountLimits();
     both=Promise.all([call('carnet/adresses',{body:address(301),cookies:b}),call('carnet/adresses',{body:address(302),cookies:b})]);
     let waiting=0;
     for(let i=0;i<200&&waiting<2;i++){ await new Promise(r=>setTimeout(r,20)); waiting=(await pool.query("SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'")).rows[0].n; }
     assert.equal(waiting,2,'les deux ajouts attendent en même temps');
     await holder.query('COMMIT');
   } finally { holder.release(); }
   const statuses=(await both).map(r=>r.status).sort();
   assert.deepEqual(statuses,[200,409]);
   assert.equal((await pool.query("SELECT count(*)::int n FROM site_account_address WHERE user_id=$1 AND kind='delivery'",[id])).rows[0].n,20);
 });

 await t.test('carnet éteint : 404 avant tout autre contrôle, même pour un envoi mal formé ou d’une autre origine',async()=>{
   const off=createAccountService(pool,{...env,SITE_ACCOUNT_BOOK_ENABLED:''});
   const raw=async(init)=>off.handle(new Request(`${env.SITE_PUBLIC_ORIGIN}/api/compte/carnet/adresses`,{method:'POST',...init}));
   const cases={texte:{headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'text/plain'},body:'x'},origine:{headers:{origin:'https://ailleurs.example.invalid','content-type':'application/json'},body:'{}'},
     malforme:{headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'application/json'},body:'{'},profil:null};
   for(const [name,init] of Object.entries(cases)){
     const r=name==='profil'?await off.handle(new Request(`${env.SITE_PUBLIC_ORIGIN}/api/compte/carnet/profil`,{method:'POST',headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'application/json'},body:'{}'})):await raw(init);
     assert.equal(r.status,404,name); assert.equal(r.headers.get('cache-control'),'private, no-store',name);
   }
 });

 await t.test('écritures du carnet : refus de format et panne repartent privés, avec le cookie de session renouvelé',async()=>{
   const id=(await pool.query('SELECT id FROM site_account_user WHERE email=$1',[bruno])).rows[0].id;
   const notJson=await service.handle(new Request(`${env.SITE_PUBLIC_ORIGIN}/api/compte/carnet/adresses`,{method:'POST',headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'text/plain'},body:'x'}));
   assert.equal(notJson.status,415); assert.equal(notJson.headers.get('cache-control'),'private, no-store'); assert.equal(notJson.headers.get('vary'),'cookie');
   const broken=createAccountService(new Proxy(pool,{get(target,key){
     if(key==='query') return (text,...rest)=>typeof text==='string'&&/UPDATE site_account_address/.test(text)?Promise.reject(new Error('panne fictive')):target.query(text,...rest);
     const v=Reflect.get(target,key); return typeof v==='function'?v.bind(target):v; }}),env);
   const someId=(await get('carnet',b)).body.book.delivery[0].id;
   await pool.query(`UPDATE site_account_session SET "expiresAt"=now()+interval '5 days', "updatedAt"=now()-interval '2 days' WHERE "userId"=$1`,[id]);
   resetAccountLimits(); const r=await call(`carnet/adresses/${someId}`,{body:address(400),cookies:b,svc:broken});
   assert.equal(r.status,503); assert.equal(r.headers.get('cache-control'),'private, no-store'); assert.equal(r.headers.get('vary'),'cookie');
   assert.ok(r.headers.getSetCookie().some(c=>/session_token=[^;]+/.test(c)),'le cookie renouvelé repart avec le 503');
 });

 await t.test('limite du carnet : 30 écritures acceptées par compte en 10 minutes ; les refus de validation ne comptent pas',async()=>{
   // Une adresse réseau différente à chaque envoi (plage de documentation) : seul le seau du compte est mis à l'épreuve.
   const proxied=createAccountService(pool,{...env,SITE_TRUSTED_PROXY_HOPS:'1'});
   const cookie=[...b].map(([k,v])=>`${k}=${v}`).join('; '); let n=0;
   const write=async body=>{ n++; const r=await proxied.handle(new Request(`${env.SITE_PUBLIC_ORIGIN}/api/compte/carnet/profil`,{method:'POST',
     headers:{origin:env.SITE_PUBLIC_ORIGIN,'content-type':'application/json',cookie,'x-forwarded-for':`198.51.100.${n%250+1}`},body:JSON.stringify(body)})); return r.status; };
   const valid={name:'Bruno Exemple',phone:'0100000002',customerType:'autres'}, invalid={...valid,phone:'12'};
   resetAccountLimits();
   for(let i=0;i<12;i++) assert.equal(await write(invalid),400,`refus ${i+1}`);
   for(let i=0;i<30;i++) assert.equal(await write(valid),200,`écriture ${i+1}, après 12 refus non comptés`);
   assert.equal(await write(valid),429,'la 31e écriture acceptée en 10 minutes est refusée');
   assert.equal(await write(invalid),400,'un refus de validation reste un refus, pas une limite');
   resetAccountLimits();
 });

 await t.test('sans session : 401 ; compte non confirmé : 401 ; autre origine : 403 ; interrupteur éteint : 404',async()=>{
   assert.equal((await get('carnet',jar())).status,401);
   assert.equal((await post('carnet/adresses',address(50),jar())).status,401);
   assert.equal((await post('carnet/adresses',address(50),a,{origin:'https://ailleurs.example.invalid'})).status,403);
   assert.equal((await get('carnet?x=1',a)).status,404,'aucun paramètre admis');
   assert.equal((await post('carnet/adresses/pas-un-identifiant',address(50),a)).status,404);
   const off=createAccountService(pool,{...env,SITE_ACCOUNT_BOOK_ENABLED:''});
   assert.equal((await get('carnet',a,off)).status,404);
   resetAccountLimits(); assert.equal((await call('carnet/adresses',{body:address(50),cookies:a,svc:off})).status,404);
   assert.equal((await get('session',a,off)).status,200,'les comptes restent ouverts');
   const eve='eve-carnet@example.invalid'; const e=await account(eve);
   await pool.query('UPDATE site_account_user SET "emailVerified"=false WHERE email=$1',[eve]);
   assert.equal((await get('carnet',e)).status,401);
   assert.equal((await post('carnet/adresses',address(51),e)).status,401);
 });

 await t.test('compte supprimé : son carnet part avec lui',async()=>{
   const id=(await pool.query('SELECT id FROM site_account_user WHERE email=$1',[alice])).rows[0].id;
   assert.ok((await pool.query('SELECT count(*)::int n FROM site_account_address WHERE user_id=$1',[id])).rows[0].n>0);
   await pool.query('DELETE FROM site_account_user WHERE id=$1',[id]);
   assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_address WHERE user_id=$1',[id])).rows[0].n,0);
 });
});

test('préremplissage : seulement les champs vides ; adresses pour une commande seulement',()=>{
 const book={profile:{name:'Alice Exemple',email:'alice@example.invalid',phone:'0100000001'},
  delivery:[{name:'Service 1',line1:'1 rue de l’Exemple',line2:null,postal_code:'00000',city:'Ville-Fictive'},{name:'Service 2',line1:'2 rue',line2:'Bât. B',postal_code:'00001',city:'Autre'}],
  billing:{name:'Compta',line1:'3 rue',line2:null,postal_code:'00002',city:'Facture-Ville'}};
 const E={name:'',line1:'',line2:'',postal_code:'',city:''};
 const blank={contact:{organisation_name:'',contact_name:'',email:'',phone:''},delivery:E,billing:E,billingOther:false};
 const order=prefill(book,'order',blank);
 assert.deepEqual(order.contact,{organisation_name:'',contact_name:'Alice Exemple',email:'alice@example.invalid',phone:'0100000001'},'organisation jamais devinée');
 assert.deepEqual(order.delivery,{name:'Service 1',line1:'1 rue de l’Exemple',line2:'',postal_code:'00000',city:'Ville-Fictive'},'la première livraison du carnet');
 assert.equal(order.billing.city,'Facture-Ville'); assert.equal(order.billingOther,true);
 const quote=prefill(book,'quote',blank);
 assert.deepEqual(quote.delivery,E,'un devis ne reçoit aucune adresse'); assert.equal(quote.billingOther,false); assert.equal(quote.contact.email,'alice@example.invalid');
 const typed={contact:{organisation_name:'Mairie',contact_name:'Déjà tapé',email:'autre@example.invalid',phone:''},delivery:{...E,city:'Tapée'},billing:E,billingOther:false};
 const kept=prefill(book,'order',typed);
 assert.equal(kept.contact.contact_name,'Déjà tapé'); assert.equal(kept.contact.email,'autre@example.invalid'); assert.equal(kept.contact.phone,'0100000001');
 assert.deepEqual(kept.delivery,{...E,city:'Tapée'},'une saisie commencée n’est jamais écrasée');
 const none=prefill({...book,delivery:[],billing:null},'order',blank);
 assert.deepEqual(none.delivery,E); assert.equal(none.billingOther,false);
});
