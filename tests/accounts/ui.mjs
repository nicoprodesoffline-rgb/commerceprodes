// Recette navigateur de comptes, sans téléchargement : PLAYWRIGHT_DIR et CHROMIUM déjà installés.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { migrate } from '../../scripts/db/migrate.mjs';
const ROOT=path.resolve(import.meta.dirname,'../..');
const require=createRequire(path.join(process.env.PLAYWRIGHT_DIR,'package.json'));
const {chromium}=require('playwright');
const baseUrl=process.env.SITE_TEST_DATABASE_URL || 'postgres://prodes_site:local-dev-only@localhost:54318/prodes_site_accounts_test';
assert.match(new URL(baseUrl).pathname,/^\/prodes_site_[a-z0-9_]*_test$/);
const name=`prodes_site_accounts_ui_${process.pid}_${randomUUID().replaceAll('-', '').slice(0,12)}_test`;
const testUrl=new URL(baseUrl);testUrl.pathname=`/${name}`;
const URL_DB=testUrl.href;const adminUrl=new URL(URL_DB);adminUrl.pathname='/postgres';adminUrl.username='postgres';adminUrl.password='';
test('comptes navigateur : mobile, clavier, inscription, confirmation, connexion et déconnexion',async()=>{
 const admin=new pg.Client({connectionString:adminUrl.href});await admin.connect();await admin.query(`CREATE DATABASE "${name}" OWNER prodes_site`);
 let pool,browser,server,shots;
 const base='http://127.0.0.1:3382';
 const logs=[];
 try {
  shots=await mkdtemp(path.join(tmpdir(),'accounts-ui-'));
  pool=new pg.Pool({connectionString:URL_DB});await migrate(URL_DB,()=>{});
  server=spawn(process.execPath,[path.join(ROOT,'node_modules/next/dist/bin/next'),'start','-H','127.0.0.1','-p','3382'],{cwd:ROOT,env:{PATH:process.env.PATH,HOME:process.env.HOME,NEXT_TELEMETRY_DISABLED:'1',SITE_ACCOUNTS_ENABLED:'1',SITE_ACCOUNT_REQUESTS_ENABLED:'1',SITE_ACCOUNT_BOOK_ENABLED:'1',SITE_ACCOUNTS_SECRET:'factice-navigateur-pour-tests-0123456789',SITE_PUBLIC_ORIGIN:base,SITE_DATABASE_URL:URL_DB,SITE_CATALOG_SOURCE:'fixture',SITE_CATALOG_FIXTURE:'F_SELL_WINDOWS/snapshot_s7.json',SITE_NOW_UTC:'2026-10-20T09:00:00Z'},stdio:['ignore','pipe','pipe']});server.stdout.on('data',d=>logs.push(String(d)));server.stderr.on('data',d=>logs.push(String(d)));
  let ready=false;for(let i=0;i<200;i++){if(server.exitCode!==null)throw Error(logs.join(''));try{await fetch(base+'/compte');ready=true;break;}catch{await delay(100);}}assert.ok(ready);
  browser=await chromium.launch({executablePath:process.env.CHROMIUM,headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/compte/inscription');await page.keyboard.press('Tab');assert.notEqual(await page.evaluate(()=>document.activeElement.tagName),'BODY');
  await page.getByLabel('Nom',{exact:true}).fill('Camille Exemple');await page.getByLabel('E-mail',{exact:true}).fill('camille-ui@example.invalid');await page.getByLabel('Mot de passe',{exact:true}).fill('Phrase fictive de navigateur 123456!');await page.getByLabel('Téléphone',{exact:true}).fill('0100000000');await page.getByLabel('Vous êtes').selectOption('collectivite');
  await page.screenshot({path:path.join(shots,'account-mobile.png'),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('button',{name:'Créer mon compte'}).click();await page.getByRole('status').waitFor();
  const text=(await pool.query("SELECT body FROM site_account_mail WHERE kind='confirm'")).rows[0].body;
  const token=/#token=([^\s]+)/.exec(text)[1];
  await page.goto(base+'/compte/confirmation#token='+token);await page.getByRole('button',{name:'Confirmer mon adresse',exact:true}).waitFor();assert.equal(new URL(page.url()).hash,'');
  await page.getByRole('button',{name:'Confirmer mon adresse',exact:true}).click();await page.getByText('Votre adresse est confirmée.',{exact:false}).waitFor();
  await page.goto(base+'/compte/connexion');await page.getByLabel('E-mail',{exact:true}).fill('camille-ui@example.invalid');await page.getByLabel('Mot de passe',{exact:true}).fill('Phrase fictive de navigateur 123456!');await page.getByRole('button',{name:'Se connecter',exact:true}).click();await page.getByTestId('account-profile').waitFor();
  const sessionCookie=(await page.context().cookies()).find(c=>c.name.includes('prodes-account.session_token'));assert.ok(sessionCookie?.httpOnly);
  const storage=await page.evaluate(()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)]));assert.ok(!storage.includes(sessionCookie.value));assert.ok(!storage.includes('camille-ui@example.invalid'));assert.ok(!storage.includes('Phrase fictive de navigateur'));
  assert.ok(!(await page.evaluate(()=>document.cookie)).includes('prodes-account.session_token'));
  await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(shots,'account-desktop.png'),fullPage:true});
  // Cercle C, PR 3 : une demande transmise du même e-mail, retrouvée dans « Mes demandes » avec ses lignes et son PDF.
  const H='a'.repeat(64);const c=await pool.connect();
  try{await c.query('BEGIN');const q=await c.query(`INSERT INTO site_quote_request (quote_ref,idempotency_key,request_fingerprint,contact,status,access_token_sha256,created_at_utc,number,privacy_notice,amounts,acked_at,document_kind,document_pdf,document_sha256,document_deposited_at)
    VALUES ('Q-ui-1','idem-Q-ui-1',$1,$2,'RECEIVED',$1,'2026-11-01T10:00:00Z','DEV-2026-000001','v1',$3,now(),'demande_de_devis',$4,$1,now()) RETURNING id`,[H,{organisation:null,name:'Camille Exemple',email:'camille-ui@example.invalid',phone:null},{total_ht:'10.00',total_tva:'2.00',total_ttc:'12.00'},Buffer.from('%PDF-1.4 essai')]);
    await c.query(`INSERT INTO site_quote_line (quote_id,line_no,public_item_key,variant_axes,quantity,priced,item_label) VALUES ($1,1,'PI-012345678','{}',2,false,'Article fictif')`,[q.rows[0].id]);await c.query('COMMIT');}
  catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('link',{name:'Mes demandes'}).click();await page.getByTestId('account-requests').waitFor();
  await page.getByRole('link',{name:/Demande de devis DEV-2026-000001/}).click();await page.getByTestId('account-request').waitFor();
  await page.getByRole('cell',{name:'Article fictif'}).waitFor();await page.getByRole('link',{name:'Télécharger le PDF'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'détail sans défilement en largeur à 390 px');
  await page.screenshot({path:path.join(shots,'account-request-mobile.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:1000});
  const edges=await page.evaluate(()=>{const t=document.querySelector('[data-testid="account-request"] table').getBoundingClientRect();const d=document.querySelector('[data-testid="account-request-totals"]').getBoundingClientRect();return {table:t.right,totals:d.right};});
  assert.ok(Math.abs(edges.table-edges.totals)<=2,`totaux sous la colonne « Total HT » en 1440 (${JSON.stringify(edges)})`);
  await page.screenshot({path:path.join(shots,'account-request-desktop.png'),fullPage:true});
  // Cercle C, PR 4 : le carnet, à 390 px puis en 1440.
  await page.setViewportSize({width:390,height:844});
  await page.goto(base+'/compte');await page.getByTestId('account-profile').waitFor();
  await page.getByRole('link',{name:'Mes coordonnées et adresses'}).click();await page.getByTestId('account-book').waitFor();
  await page.getByLabel('Téléphone').fill('01 00 00 00 09');await page.getByRole('button',{name:'Enregistrer mes coordonnées'}).click();await page.getByText('Coordonnées enregistrées.').waitFor();
  await page.getByRole('button',{name:'Ajouter une adresse de livraison'}).click();
  await page.getByRole('button',{name:'Enregistrer l’adresse'}).click();
  const form=page.getByTestId('account-address-form');
  // Revue c3 : à 390 px, le refus s'affiche dans le formulaire, sous les boutons, sans défiler.
  const refusal=form.getByRole('alert');await refusal.waitFor();assert.match(await refusal.textContent(),/Complétez le nom/);
  assert.ok(await refusal.evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}),'le refus est visible sans défiler');
  await form.getByLabel('Nom ou service destinataire').fill('Service technique fictif');await form.locator('#f-book-delivery-line1').fill('1 rue de l’Exemple');
  await form.getByLabel('Code postal').fill('00000');await form.getByLabel('Ville').fill('Ville-Fictive');
  await page.getByRole('button',{name:'Enregistrer l’adresse'}).click();await page.getByText('Adresse ajoutée.').waitFor();
  await page.getByTestId('account-delivery').getByText('Service technique fictif, 1 rue de l’Exemple, 00000 Ville-Fictive').waitFor();
  // Revue c3 : « Retirer » demande une confirmation dans la page ; jamais une boîte de dialogue du navigateur.
  let dialogs=0;page.on('dialog',d=>{dialogs++;void d.dismiss();});
  await page.getByRole('button',{name:'Retirer l’adresse Service technique fictif'}).click();
  const ask=page.getByRole('group',{name:'Confirmer le retrait de l’adresse Service technique fictif'});await ask.waitFor();
  await ask.getByRole('button',{name:'Annuler'}).click();
  assert.equal(await page.getByTestId('book-address').count(),1,'annulé : l’adresse reste');
  await page.getByRole('button',{name:'Retirer l’adresse Service technique fictif'}).click();await ask.getByRole('button',{name:'Oui, retirer'}).click();
  await page.getByTestId('account-delivery').getByText('Adresse retirée du carnet. Les demandes déjà envoyées la gardent.').waitFor();
  assert.equal(await page.getByTestId('book-address').count(),0);assert.equal(dialogs,0,'aucune boîte de dialogue du navigateur');
  await page.getByRole('button',{name:'Ajouter une adresse de livraison'}).click();
  await form.getByLabel('Nom ou service destinataire').fill('Service technique fictif');await form.locator('#f-book-delivery-line1').fill('1 rue de l’Exemple');
  await form.getByLabel('Code postal').fill('00000');await form.getByLabel('Ville').fill('Ville-Fictive');
  await page.getByRole('button',{name:'Enregistrer l’adresse'}).click();await page.getByText('Adresse ajoutée.').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'carnet sans défilement en largeur à 390 px');
  await page.screenshot({path:path.join(shots,'account-book-mobile.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(shots,'account-book-desktop.png'),fullPage:true});
  await page.goto(base+'/compte');await page.getByTestId('account-profile').waitFor();await page.setViewportSize({width:1440,height:1000});
  // Revue c3 : QR code fabriqué par le site, clé à copier, codes à garder, et activation possible seulement une fois la case cochée.
  await page.getByLabel('Votre mot de passe actuel').fill('Phrase fictive de navigateur 123456!');await page.getByRole('button',{name:'Préparer mon application'}).click();
  const qr=page.getByRole('img',{name:'QR code à scanner avec votre application d’authentification'});await qr.waitFor();assert.match(await qr.getAttribute('src'),/^data:image\/svg\+xml;base64,/);
  assert.match(await page.getByRole('link',{name:'Ajouter à mon application'}).getAttribute('href'),/^otpauth:\/\/totp\//);
  assert.equal(await page.getByRole('list',{name:'Codes de secours'}).getByRole('listitem').count(),10);
  await page.getByRole('button',{name:'Télécharger (.txt)'}).waitFor();await page.getByText('Ils ne seront plus affichés après l’activation.').waitFor();
  const confirm=page.getByRole('button',{name:'Confirmer l’activation'});assert.equal(await confirm.isDisabled(),true);
  const shown=await page.getByRole('list',{name:'Codes de secours'}).getByRole('listitem').allTextContents();
  const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Télécharger (.txt)'}).click()]);
  assert.equal(file.suggestedFilename(),'prodes-codes-de-secours.txt');const saved=await readFile(await file.path(),'utf8');for(const code of shown)assert.ok(saved.includes(code),'chaque code affiché est dans le fichier');
  await page.getByLabel('J’ai gardé mes codes de secours').check();assert.equal(await confirm.isDisabled(),false);
  const { createOTP }=await import(pathToFileURL(path.join(ROOT,'node_modules/@better-auth/utils/dist/otp.mjs')).href);
  const secret=await page.getByLabel('Clé de l’application').textContent();
  // Même calcul que le test du parcours : clé base32 -> octets, puis secret d'origine du module.
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits='';for(const c of secret.replace(/=/g,''))bits+=alphabet.indexOf(c).toString(2).padStart(5,'0');const bytes=[];for(let i=0;i+8<=bits.length;i+=8)bytes.push(parseInt(bits.slice(i,i+8),2));
  await page.getByLabel('Code affiché par l’application').fill(await createOTP(Buffer.from(bytes).toString(),{digits:6,period:30}).totp());await confirm.click();
  await page.getByText('La deuxième preuve est activée.').waitFor();assert.equal(await page.getByTestId('two-factor-setup').count(),0,'les codes ne sont plus affichés après l’activation');
  assert.equal((await pool.query('SELECT "twoFactorEnabled" FROM site_account_user')).rows[0].twoFactorEnabled,true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('button',{name:'Se déconnecter'}).click();await page.getByRole('button',{name:'Se connecter',exact:true}).waitFor();
  assert.equal(await page.getByRole('navigation',{name:'Accès au compte'}).getByRole('link',{name:'Se connecter'}).count(),0,'pas de lien vers la page courante');
  assert.equal(await page.getByRole('navigation',{name:'Accès au compte'}).getByRole('link').count(),2);assert.deepEqual(errors,[]);
 } finally {
  await browser?.close();if(server?.exitCode===null){const done=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await done;}await pool?.end();await admin.query(`DROP DATABASE "${name}"`);await admin.end();if(shots)await rm(shots,{recursive:true});
 }
});
