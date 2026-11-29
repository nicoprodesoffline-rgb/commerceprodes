import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../../.accounts-build/lib/site-accounts/cart-sync.js');
const line = (n, q = 1, axes = { a: 'x' }) => ({ public_item_key: `PI-${String(n).padStart(9, 'A')}`, variant_axes: axes, quantity: q, family_name: 'Famille', family_slug: 'famille', axes: [] });
const server = (lines, revision = 3, ack = 7, owner = 'o1') => ({ owner, revision, lines, ack });
const marker = (lines, revision = 3, ack = 7, owner = 'o1') => ({ owner, revision, fingerprint: S.fingerprint(lines), ack });

test('empreinte : insensible à l\'ordre des lignes et des axes, sensible à la quantité', () => {
  assert.equal(S.fingerprint([line(1), line(2)]), S.fingerprint([line(2), line(1)]));
  assert.equal(S.fingerprint([line(1, 1, { a: 'x', b: 'y' })]), S.fingerprint([line(1, 1, { b: 'y', a: 'x' })]));
  assert.notEqual(S.fingerprint([line(1, 1)]), S.fingerprint([line(1, 2)]));
});
test('réunion : une ligne une fois, la plus grande quantité, jamais la somme', () => {
  const merged = S.mergeLines([line(1, 2), line(2, 1)], [line(1, 5), line(3, 1)]);
  assert.deepEqual(merged.map((l) => [l.public_item_key.slice(-1), l.quantity]), [['1', 5], ['2', 1], ['3', 1]]);
  assert.equal(S.mergeLines([line(1, 1_000_000)], [line(1, 1_000_000)])[0].quantity, 1_000_000);
});
test('connexion d\'un appareil sans marque : vide prend celui du compte, compte vide reçoit celui de l\'appareil, deux paniers = conflit', () => {
  assert.equal(S.decide({ lines: [], ack: null }, server([line(1)]), null), 'adopt_server');
  assert.equal(S.decide({ lines: [line(1)], ack: 7 }, server([]), null), 'push');
  assert.equal(S.decide({ lines: [], ack: null }, server([], 0, null), null), 'in_sync');
  assert.equal(S.decide({ lines: [line(1)], ack: 7 }, server([line(1)]), null), 'in_sync');
  assert.equal(S.decide({ lines: [line(1)], ack: 7 }, server([line(2)]), null), 'conflict');
});
test('appareil déjà relié : rien, envoi, reprise du compte, ou conflit seulement si les deux ont bougé', () => {
  const base = [line(1)];
  assert.equal(S.decide({ lines: base, ack: 7 }, server(base), marker(base)), 'in_sync');
  assert.equal(S.decide({ lines: [line(1, 2)], ack: 7 }, server(base), marker(base)), 'push');
  assert.equal(S.decide({ lines: base, ack: 7 }, server([line(1), line(2)], 4), marker(base)), 'adopt_server');
  assert.equal(S.decide({ lines: [line(1, 2)], ack: 7 }, server([line(1), line(2)], 4), marker(base)), 'conflict');
  assert.equal(S.decide({ lines: [line(1, 2)], ack: 7 }, server([line(1, 2)], 4), marker(base)), 'in_sync');
});
test('le panier d\'un autre compte n\'est jamais envoyé', () => {
  const other = marker([line(9)], 5, 1, 'autre');
  assert.equal(S.decide({ lines: [line(9)], ack: 1 }, server([]), other), 'in_sync');
  assert.equal(S.decide({ lines: [line(9)], ack: 1 }, server([line(1)]), other), 'adopt_server');
});
test('choix du conflit : compte, appareil, réunion avec la génération la plus ancienne', () => {
  const local = { lines: [line(1, 2)], ack: 9 };
  const remote = { lines: [line(1, 1), line(2)], ack: 7 };
  assert.deepEqual(S.resolve('account', local, remote), { lines: remote.lines, ack: 7 });
  assert.deepEqual(S.resolve('device', local, remote), { lines: local.lines, ack: 9 });
  const merged = S.resolve('merge', local, remote);
  assert.equal(merged.ack, 7); assert.equal(merged.lines.length, 2); assert.equal(merged.lines[0].quantity, 2);
  assert.equal(S.resolve('merge', { lines: [], ack: null }, remote).ack, 7);
});
function memory() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), m }; }
test('déconnexion : le panier relié à un compte est effacé de l\'appareil, celui d\'un visiteur reste', () => {
  const owned = memory();
  owned.setItem(S.CART_KEY, '{"lines":[1]}'); S.noteLogin(owned); S.writeMarker(owned, marker([line(1)]));
  assert.equal(S.forgetAccountCart(owned), true);
  assert.equal(owned.getItem(S.CART_KEY), null); assert.equal(owned.getItem(S.MARKER_KEY), null); assert.equal(owned.getItem(S.HINT_KEY), null);
  const visitor = memory();
  visitor.setItem(S.CART_KEY, '{"lines":[1]}'); S.noteLogin(visitor);
  assert.equal(S.forgetAccountCart(visitor), false);
  assert.equal(visitor.getItem(S.CART_KEY), '{"lines":[1]}'); assert.equal(visitor.getItem(S.HINT_KEY), null);
  const broken = memory(); broken.setItem(S.MARKER_KEY, 'pas du json'); assert.equal(S.readMarker(broken), null);
});
