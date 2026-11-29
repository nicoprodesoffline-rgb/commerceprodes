import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { migrate } from '../../scripts/db/migrate.mjs';
const require = createRequire(import.meta.url);
const { createAccountService } = require('../../.accounts-build/lib/site-accounts/http.js');
const { resetAccountLimits } = require('../../.accounts-build/lib/site-ratelimit/accounts.js');
const baseUrl = process.env.SITE_TEST_DATABASE_URL;
assert.ok(baseUrl && /^prodes_site_[a-z0-9_]*_test$/.test(new URL(baseUrl).pathname.slice(1)), 'base dédiée requise, terminée par _test');
const dbName = `prodes_site_accounts_cart_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 12)}_test`;
const testUrl = new URL(baseUrl); testUrl.pathname = `/${dbName}`;
const adminUrl = new URL(testUrl.href); adminUrl.pathname = '/postgres'; adminUrl.username = 'postgres'; adminUrl.password = '';
const admin = new pg.Client({ connectionString: adminUrl.href });
const origin = 'http://localhost:3377';
const baseEnv = { SITE_ACCOUNTS_ENABLED: '1', SITE_ACCOUNTS_SECRET: 'uniquement-factice-pour-tests-0123456789', SITE_PUBLIC_ORIGIN: origin };
let pool, service, off, created = false;
before(async () => {
  await admin.connect(); await admin.query(`CREATE DATABASE "${dbName}" OWNER prodes_site`); created = true;
  pool = new pg.Pool({ connectionString: testUrl.href, max: 10 }); await migrate(testUrl.href, () => {});
  service = createAccountService(pool, { ...baseEnv, SITE_ACCOUNT_CART_ENABLED: '1' }, async () => true);
  off = createAccountService(pool, baseEnv, async () => true);
});
after(async () => { if (pool) await pool.end(); if (created) await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`); await admin.end(); });
const line = (n, q = 1) => ({ public_item_key: `PI-${String(n).padStart(9, 'A')}`, variant_axes: { couleur: 'bleu' }, quantity: q, family_name: 'Famille d\'essai', family_slug: 'famille-essai', axes: [{ label: 'Couleur', value: 'bleu' }] });
async function call(svc, action, body, jar, headers = {}) {
  const method = body === undefined ? 'GET' : 'POST';
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const r = await svc.handle(new Request(`${origin}/api/compte/${action}`, { method, headers: { origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
  for (const c of r.headers.getSetCookie()) { const pair = c.split(';')[0]; const i = pair.indexOf('='); if (pair.slice(i + 1)) jar.set(pair.slice(0, i), pair.slice(i + 1)); else jar.delete(pair.slice(0, i)); }
  return { status: r.status, body: await r.json(), headers: r.headers };
}
async function account(email) {
  const jar = new Map();
  const input = { name: 'Camille Exemple', email, password: 'Une phrase fictive assez longue 123!', phone: '0100000000', customerType: 'collectivite' };
  assert.equal((await call(service, 'register', input, jar)).status, 202);
  const mail = await pool.query("SELECT body FROM site_account_mail WHERE kind='confirm' AND recipient=$1 ORDER BY created_at DESC LIMIT 1", [email]);
  assert.equal((await call(service, 'confirm', { token: /#token=([^\s]+)/.exec(mail.rows[0].body)[1] }, jar)).status, 200);
  assert.equal((await call(service, 'login', input, jar)).status, 200);
  return jar;
}
const owners = new WeakMap();
const save = async (jar, base, lines, ack = 5, extra = {}) => {
  if (!owners.has(jar)) {
    const current = await call(service, 'panier', undefined, jar);
    if (typeof current.body.owner === 'string') owners.set(jar, current.body.owner);
  }
  return call(service, 'panier', { owner: owners.get(jar), base_revision: base, ack_sequence: ack, lines, ...extra }, jar);
};

test('panier du compte sur PostgreSQL', async (t) => {
  t.beforeEach(() => resetAccountLimits());
  const a = await account('a@example.invalid');
  const b = await account('b@example.invalid');
  await t.test('interrupteur éteint (ou comptes fermés) : introuvable, même connecté', async () => {
    assert.equal((await call(off, 'panier', undefined, a)).status, 404);
    assert.equal((await call(off, 'panier', { base_revision: 0, ack_sequence: null, lines: [] }, a)).status, 404);
    assert.equal((await call(createAccountService(pool, { SITE_ACCOUNT_CART_ENABLED: '1' }), 'panier', undefined, a)).status, 404);
  });
  await t.test('sans connexion : refus et rien d\'écrit', async () => {
    assert.equal((await call(service, 'panier', undefined, new Map())).status, 401);
    assert.equal((await save(new Map(), 0, [line(1)])).status, 401);
    assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_cart')).rows[0].n, 0);
  });
  await t.test('jeton A sous session B : 409 owner_changed, même révision, aucun panier créé ni modifié', async () => {
    const beforeA = (await call(service, 'panier', undefined, a)).body;
    const beforeB = (await call(service, 'panier', undefined, b)).body;
    assert.equal(beforeA.revision, beforeB.revision);
    const refused = await save(b, beforeB.revision, [line(99)], 5, { owner: beforeA.owner });
    assert.equal(refused.status, 409); assert.equal(refused.body.conflict, true); assert.equal(refused.body.owner_changed, true);
    assert.deepEqual(refused.body, { conflict: true, owner_changed: true, ...beforeB });
    assert.deepEqual((await call(service, 'panier', undefined, a)).body, beforeA);
    assert.deepEqual((await call(service, 'panier', undefined, b)).body, beforeB);
    assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_cart')).rows[0].n, 0);
  });
  await t.test('owner obligatoire : champ absent ou invalide refusé 400 sans écriture', async () => {
    const body = { base_revision: 0, ack_sequence: 5, lines: [line(99)] };
    assert.equal((await call(service, 'panier', body, a)).status, 400);
    for (const owner of [null, 1, '', 'incorrect']) assert.equal((await call(service, 'panier', { ...body, owner }, a)).status, 400);
    assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_cart')).rows[0].n, 0);
  });
  await t.test('lecture vide, écriture, relecture : la révision monte, aucun prix n\'est stocké', async () => {
    const empty = await call(service, 'panier', undefined, a);
    assert.equal(empty.status, 200); assert.equal(empty.body.revision, 0); assert.deepEqual(empty.body.lines, []);
    const first = await save(a, 0, [line(1, 2), line(2)]);
    assert.equal(first.status, 200); assert.equal(first.body.revision, 1);
    const second = await save(a, 1, [line(1, 3)], 6);
    assert.equal(second.body.revision, 2);
    const read = await call(service, 'panier', undefined, a);
    assert.equal(read.body.ack_sequence, 6); assert.equal(read.body.lines.length, 1); assert.equal(read.body.lines[0].quantity, 3);
    assert.equal(read.headers.get('cache-control'), 'no-store');
    assert.doesNotMatch(JSON.stringify(read.body) + JSON.stringify((await pool.query('SELECT * FROM site_account_cart')).rows), /amount|prix|price/i);
  });
  await t.test('version périmée : refus 409 avec l\'état courant, rien n\'est écrasé', async () => {
    const stale = await save(a, 1, [line(9, 9)]);
    assert.equal(stale.status, 409); assert.equal(stale.body.conflict, true); assert.equal(stale.body.revision, 2);
    assert.equal(stale.body.lines[0].quantity, 3);
    const again = await save(a, 0, [line(9)]);
    assert.equal(again.status, 409);
    assert.equal((await call(service, 'panier', undefined, a)).body.lines[0].quantity, 3);
  });
  await t.test('deux appareils en même temps sur la même révision : un seul gagne, l\'autre reçoit l\'état gagnant', async () => {
    const other = new Map(a); // même compte, autre appareil (même session de test)
    const [x, y] = await Promise.all([save(a, 2, [line(4, 4)]), save(other, 2, [line(5, 5)])]);
    assert.deepEqual([x.status, y.status].sort(), [200, 409]);
    const loser = x.status === 409 ? x : y; const winner = x.status === 200 ? x : y;
    assert.equal(loser.body.revision, winner.body.revision);
    assert.equal((await call(service, 'panier', undefined, a)).body.revision, 3);
  });
  await t.test('premier envoi simultané : une seule création', async () => {
    const [x, y] = await Promise.all([save(b, 0, [line(7)]), save(b, 0, [line(8)])]);
    assert.deepEqual([x.status, y.status].sort(), [200, 409]);
    assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_cart WHERE user_id=(SELECT id FROM site_account_user WHERE email=$1)', ['b@example.invalid'])).rows[0].n, 1);
  });
  await t.test('isolement : le propriétaire vient de la session, jamais du corps', async () => {
    const mine = await call(service, 'panier', undefined, b);
    assert.ok(mine.body.lines.length === 1);
    const ownerA = (await call(service, 'panier', undefined, a)).body.owner;
    assert.notEqual(mine.body.owner, ownerA);
    const userA = (await pool.query('SELECT id FROM site_account_user WHERE email=$1', ['a@example.invalid'])).rows[0].id;
    assert.equal((await save(b, mine.body.revision, [line(1)], 1, { user_id: userA })).status, 400);
    assert.equal((await call(service, 'panier?x=1', undefined, b)).status, 404);
    const before = (await call(service, 'panier', undefined, a)).body;
    await save(b, mine.body.revision, [line(77, 7)]);
    assert.deepEqual((await call(service, 'panier', undefined, a)).body, before);
  });
  await t.test('corps refusés : champs en trop, clé invalide, quantité, doublon, trop de lignes, JSON de travers', async () => {
    const rev = (await call(service, 'panier', undefined, a)).body.revision;
    const bad = [
      [{ ...line(1), prix: '1.00' }], [{ ...line(1), public_item_key: 'PI-123' }], [line(1, 0)], [line(1, 1_000_001)], [line(1, 1.5)],
      [line(1), line(1, 2)], Array.from({ length: 101 }, (_, i) => line(i + 1)), [{ ...line(1), variant_axes: { a: 1 } }], 'pas un tableau',
    ];
    for (const lines of bad) assert.equal((await save(a, rev, lines)).status, 400, JSON.stringify(lines).slice(0, 60));
    assert.equal((await save(a, -1, [])).status, 400); assert.equal((await save(a, rev, [], -3)).status, 400);
    assert.equal((await save(a, rev, [], 5, { extra: 1 })).status, 400);
    assert.equal((await call(service, 'panier', { lines: [] }, a)).status, 400);
    assert.equal((await save(a, rev, Array.from({ length: 100 }, (_, i) => line(i + 1)))).status, 200);
    assert.equal((await call(service, 'panier', undefined, a)).body.revision, rev + 1);
  });
  await t.test('origine étrangère, type de contenu et taille : refus avant toute écriture', async () => {
    const rev = (await call(service, 'panier', undefined, a)).body.revision;
    assert.equal((await call(service, 'panier', { base_revision: rev, ack_sequence: 1, lines: [] }, a, { origin: 'https://foreign.example.invalid' })).status, 403);
    assert.equal((await call(service, 'panier', { base_revision: rev, ack_sequence: 1, lines: [] }, a, { 'content-type': 'text/plain' })).status, 415);
    const big = await service.handle(new Request(`${origin}/api/compte/panier`, { method: 'POST', headers: { origin, 'content-type': 'application/json', 'content-length': '70000', cookie: [...a].map(([k, v]) => `${k}=${v}`).join('; ') }, body: '{}' }));
    assert.equal(big.status, 413);
    assert.equal((await call(service, 'panier', undefined, a)).body.revision, rev);
  });
  await t.test('deux comptes fictifs ne voient jamais le panier l\'un de l\'autre, même en essayant des URL et des identifiants', async () => {
    const userA = (await pool.query('SELECT id FROM site_account_user WHERE email=$1', ['a@example.invalid'])).rows[0].id;
    const cartA = (await call(service, 'panier', undefined, a)).body;
    const ownerA = cartA.owner;
    assert.ok(cartA.lines.length > 0);
    const mine = (await call(service, 'panier', undefined, b)).body;
    assert.notEqual(mine.owner, ownerA);
    const seen = JSON.stringify(mine.lines);
    for (const action of [`panier/${ownerA}`, `panier/${userA}`, `panier/..%2F${userA}`, `panier?user_id=${userA}`, `panier?owner=${ownerA}`, `panier/`, `PANIER`, `panier%00`]) {
      const r = await call(service, action, undefined, b);
      if (r.status === 200) assert.equal(JSON.stringify(r.body.lines), seen, action); // jamais le panier de A
      else assert.ok([404, 400, 401].includes(r.status), `${action} → ${r.status}`);
      assert.ok(!JSON.stringify(r.body).includes(userA), action);
    }
    const asB = await call(service, 'panier', { owner: ownerA, base_revision: mine.revision, ack_sequence: 1, lines: [line(55, 5)] }, b);
    assert.equal(asB.status, 409); assert.equal(asB.body.owner_changed, true);
    assert.equal(JSON.stringify(asB.body.lines), seen); // la réponse ne montre que le panier de B
    assert.equal((await call(service, 'panier', undefined, a)).body.revision, cartA.revision);
    assert.deepEqual((await call(service, 'panier', undefined, a)).body.lines, cartA.lines);
    assert.equal(JSON.stringify((await call(service, 'panier', undefined, b)).body.lines), seen);
  });
  await t.test('déconnexion : le panier reste au compte, plus lisible sans session ; suppression du compte l\'efface', async () => {
    assert.equal((await call(service, 'logout', {}, b)).status, 200);
    assert.equal((await call(service, 'panier', undefined, b)).status, 401);
    const input = { email: 'b@example.invalid', password: 'Une phrase fictive assez longue 123!' };
    assert.equal((await call(service, 'login', input, b)).status, 200);
    assert.equal((await call(service, 'panier', undefined, b)).body.lines[0].quantity, 7);
    await pool.query("DELETE FROM site_account_user WHERE email='b@example.invalid'");
    assert.equal((await pool.query('SELECT count(*)::int n FROM site_account_cart')).rows[0].n, 1);
  });
});
