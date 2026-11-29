// Cercle C, étape 7 (EC, 29/11) : un message du compte écrit par le site prend le texte du document site_commerce.v2 actif, en base réelle.
// Base PostgreSQL dédiée, créée puis supprimée ; textes et adresses inventés ; mode fichier vers un dossier temporaire ; aucun envoi.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { migrate } from '../../scripts/db/migrate.mjs';
const require = createRequire(import.meta.url);
const { accountMail } = require('../../.accounts-build/lib/site-accounts/mail.js');
const { refreshAccountTexts } = require('../../.accounts-build/lib/site-accounts/texts.js');
const { createAccountService } = require('../../.accounts-build/lib/site-accounts/http.js');
const { resetAccountLimits } = require('../../.accounts-build/lib/site-ratelimit/accounts.js');
const baseUrl = process.env.SITE_TEST_DATABASE_URL;
assert.ok(baseUrl && /^prodes_site_[a-z0-9_]*_test$/.test(new URL(baseUrl).pathname.slice(1)), 'base dédiée requise, terminée par _test');
const dbName = `prodes_site_accounts_texts_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 12)}_test`;
const testUrl = new URL(baseUrl); testUrl.pathname = `/${dbName}`;
const adminUrl = new URL(testUrl.href); adminUrl.pathname = '/postgres'; adminUrl.username = 'postgres'; adminUrl.password = '';
const admin = new pg.Client({ connectionString: adminUrl.href });
let pool, created = false, dir;
const env = { SITE_ACCOUNTS_ENABLED: '1', SITE_ACCOUNTS_SECRET: 'uniquement-factice-pour-tests-0123456789', SITE_PUBLIC_ORIGIN: 'http://localhost:3379' };
const valid = JSON.parse(fs.readFileSync(new URL('../../lib/site-commerce/fixtures/site_commerce_v2/valid.json', import.meta.url), 'utf8'));
before(async () => {
  await admin.connect(); await admin.query(`CREATE DATABASE "${dbName}" OWNER prodes_site`); created = true;
  pool = new pg.Pool({ connectionString: testUrl.href, max: 4 }); await migrate(testUrl.href, () => {});
  dir = await mkdtemp(path.join(tmpdir(), 'accounts-texts-'));
});
after(async () => { if (dir) await rm(dir, { recursive: true }); if (pool) await pool.end(); if (created) await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`); await admin.end(); });

async function user() {
  const id = randomUUID();
  await pool.query('INSERT INTO site_account_user(id,name,email,"emailVerified","createdAt","updatedAt",phone,"customerType") VALUES($1,$2,$3,false,now(),now(),$4,$5)', [id, 'Camille Exemple', `${id.slice(0, 8)}@example.invalid`, '0100000000', 'collectivite']);
  return { id, email: `${id.slice(0, 8)}@example.invalid` };
}
async function lastMail(u, kind) { return (await pool.query('SELECT subject, body FROM site_account_mail WHERE user_id=$1 AND kind=$2 ORDER BY created_at DESC LIMIT 1', [u.id, kind])).rows[0]; }

test('document v2 actif : objet et texte de la Factory, lien posé à la place de {lien} ; sans document : textes du site', async () => {
  const u = await user();
  await accountMail(pool, env, u, 'confirm');
  assert.equal((await lastMail(u, 'confirm')).subject, 'Confirmez votre compte PRODES', 'aucun document actif');
  const doc = JSON.parse(valid.document_text);
  await pool.query('INSERT INTO site_commerce_active(singleton,commerce_sequence,publication_id,payload_sha256,document_bytes,ack_bytes) VALUES(1,$1,$2,$3,$4,$5)',
    [doc.commerce_sequence, doc.publication_id, doc.payload_sha256, Buffer.from(valid.document_text, 'utf8'), Buffer.from('{}', 'utf8')]);
  await refreshAccountTexts(pool);
  for (const kind of ['confirm', 'reset']) {
    await accountMail(pool, { ...env, SITE_ACK_MAIL_MODE: 'fichier', SITE_ACK_MAIL_DIR: dir }, u, kind);
    const mail = await lastMail(u, kind);
    assert.equal(mail.subject, doc.account_messages[kind].subject, kind);
    assert.doesNotMatch(mail.body, /\{lien\}/);
    assert.match(mail.body, new RegExp(`^${doc.account_messages[kind].body.split('{lien}')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}http://localhost:3379/compte/`));
    assert.match(mail.body, /#token=[A-Za-z0-9_-]+/);
  }
  const files = await readdir(dir);
  assert.equal(files.length, 2);
  const eml = await readFile(path.join(dir, files.sort()[0]), 'utf8');
  assert.match(eml, /Subject: =\?UTF-8\?B\?/);
  await accountMail(pool, env, u, 'two_factor_changed');
  assert.equal((await lastMail(u, 'two_factor_changed')).subject, 'Deuxième preuve de connexion modifiée', 'hors du document : toujours le texte du site');
  await pool.query('UPDATE site_commerce_active SET payload_sha256=$1', ['0'.repeat(64)]);
  await refreshAccountTexts(pool);
  await accountMail(pool, env, u, 'reset');
  assert.equal((await lastMail(u, 'reset')).subject, 'Retrouvez votre accès PRODES', 'document altéré : jamais servi, textes du site');
});

test('lecture du document en échec : le message est quand même écrit, avec les textes du site', async () => {
  const u = await user();
  await refreshAccountTexts({ query: async () => { throw Object.assign(new Error('refus simulé'), { code: '42501' }); } });
  await accountMail(pool, env, u, 'confirm');
  assert.equal((await lastMail(u, 'confirm')).subject, 'Confirmez votre compte PRODES');
});

test('accès perdu : la même lecture des textes pour une adresse connue ou absente (aucun délai propre au compte)', async () => {
  const known = await user();
  const service = createAccountService(pool, env);
  const original = pool.query.bind(pool);
  let reads = 0;
  pool.query = (text, ...rest) => { if (typeof text === 'string' && text.includes('site_commerce_active')) reads += 1; return original(text, ...rest); };
  const clientReads = [];
  // pg appelle aussi connect(rappel) depuis pool.query : les deux formes sont gardées ; chaque client n'est enveloppé qu'une fois.
  const connect = pool.connect.bind(pool);
  const wrapped = new WeakSet();
  const wrap = (c) => { if (c && !wrapped.has(c)) { wrapped.add(c); const q = c.query.bind(c); c.query = (text, ...rest) => { if (typeof text === 'string' && text.includes('site_commerce_active')) clientReads.push(text); return q(text, ...rest); }; } return c; };
  pool.connect = (callback) => callback ? connect((err, c, done) => callback(err, wrap(c), done)) : connect().then(wrap);
  try {
    const ask = async (email) => {
      resetAccountLimits(); reads = 0; clientReads.length = 0;
      const r = await service.handle(new Request(`${env.SITE_PUBLIC_ORIGIN}/api/compte/request-reset`, { method: 'POST', headers: { origin: env.SITE_PUBLIC_ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ email }) }));
      return [r.status, reads, clientReads.length];
    };
    const absent = await ask('absent-textes@example.invalid');
    const present = await ask(known.email);
    // Toute requête passe par un client (pool.query y compris) : une seule lecture du document, pour l'adresse absente comme connue.
    assert.deepEqual([absent[0], absent[2]], [202, 1]);
    assert.deepEqual(present, absent, 'une lecture dans les deux cas, aucune de plus quand le compte existe');
  } finally { pool.query = original; pool.connect = connect; }
});
