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

test('contrôle initial en panne : une ancienne marque ne permet aucun envoi ni affichage sous B', () => {
  const old = marker([line(1)]);
  assert.equal(S.canPush(null, 'session-B'), false);
  assert.equal(S.canShowOwnedCart(old, null, 'session-B'), false);
  const verified = { hint: 'session-A', owner: old.owner };
  assert.equal(S.canPush(verified, 'session-B'), false);
  assert.equal(S.canPush(verified, 'session-A'), true);
  assert.equal(S.canShowOwnedCart(old, verified, 'session-B'), false);
  assert.equal(S.canShowOwnedCart(null, null, null), true);
});
test('chaque connexion renouvelle le hint ; lectures et envois tardifs sont périmés après changement ou disparition', () => {
  const st = memory(); S.noteLogin(st); const a = st.getItem(S.HINT_KEY);
  S.noteLogin(st); const b = st.getItem(S.HINT_KEY);
  assert.ok(a && b); assert.notEqual(a, '1'); assert.notEqual(a, b);
  assert.equal(S.isCurrent(a, a), true);
  assert.equal(S.isCurrent(a, b), false);
  assert.equal(S.isCurrent(a, null), false);
  assert.equal(S.isCurrent(null, null), false);
  assert.equal(S.isCurrent('', ''), false);
});
test('un conflit A ne peut être résolu sous B ou après déconnexion, quel que soit le choix', () => {
  const local = { lines: [line(2)], ack: 7 };
  const pending = { hint: 'A', server: server([line(1)]) };
  for (const choice of ['account', 'device', 'merge']) {
    assert.equal(S.resolvePending(pending, 'B', choice, local), null);
    assert.equal(S.resolvePending(pending, null, choice, local), null);
    assert.ok(S.resolvePending(pending, 'A', choice, local));
  }
});
test('stockage inter-onglets : changement de connexion ou propriétaire invalide le contrôle et le conflit', () => {
  assert.equal(S.shouldRecheck(S.HINT_KEY, 'A', 'B'), true);
  assert.equal(S.shouldRecheck(S.HINT_KEY, 'A', null), true);
  assert.equal(S.shouldRecheck(S.HINT_KEY, 'A', 'A'), false);
  const a = JSON.stringify(marker([line(1)]));
  assert.equal(S.shouldRecheck(S.MARKER_KEY, a, null), true);
  assert.equal(S.shouldRecheck(S.MARKER_KEY, a, JSON.stringify(marker([], 4, null, 'B'))), true);
  assert.equal(S.shouldRecheck(S.MARKER_KEY, a, JSON.stringify(marker([], 4))), false);
  assert.equal(S.shouldRecheck(S.CART_KEY, a, null), false);
});
test('404 : seul le hint disparaît, aucune reprise via la marque ; la déconnexion efface encore le panier', () => {
  const st = memory(); S.noteLogin(st); S.writeMarker(st, marker([line(1)]));
  st.setItem(S.CART_KEY, '{"lines":[1]}');
  S.disableAccountCart(st);
  assert.equal(st.getItem(S.HINT_KEY), null);
  assert.ok(S.readMarker(st)); assert.equal(st.getItem(S.CART_KEY), '{"lines":[1]}');
  assert.equal(S.isCurrent(st.getItem(S.HINT_KEY), st.getItem(S.HINT_KEY)), false);
  assert.equal(S.forgetAccountCart(st), true);
  assert.equal(st.getItem(S.CART_KEY), null);
});
test('contrôle B : le panier marqué A est écarté avant la décision, même si B est vide', () => {
  const old = marker([line(9)]);
  for (const remote of [server([], 0, null, 'B'), server([line(2)], 1, 7, 'B')]) {
    const next = S.reconcile({ lines: [line(9)], ack: 7 }, remote, old);
    assert.deepEqual(next.local, { lines: [], ack: null });
    assert.notEqual(next.decision, 'push');
    assert.notEqual(next.decision, 'conflict');
  }
});
test('refus owner_changed : panier et marque effacés, hint préservé pour le nouveau contrôle', () => {
  const st = memory(); S.noteLogin(st); const hint = st.getItem(S.HINT_KEY);
  S.writeMarker(st, marker([line(1)])); st.setItem(S.CART_KEY, '{"lines":[1]}');
  S.discardOwnedCart(st);
  assert.equal(st.getItem(S.CART_KEY), null); assert.equal(S.readMarker(st), null);
  assert.equal(st.getItem(S.HINT_KEY), hint);
});
test('réunion de 120 lignes : refus entier et bouton indisponible ; 100 lignes ou doublons restent possibles', () => {
  const local = { lines: Array.from({ length: 60 }, (_, i) => line(i)), ack: 7 };
  const remote = server(Array.from({ length: 60 }, (_, i) => line(i + 60)));
  assert.equal(S.mergeLines(local.lines, remote.lines), null);
  assert.equal(S.resolve('merge', local, remote), null);
  assert.equal(S.conflictDetails(local, remote).canMerge, false);
  assert.equal(S.resolve('account', local, remote).lines.length, 60);
  assert.equal(S.resolve('device', local, remote).lines.length, 60);
  assert.equal(S.mergeLines(local.lines, remote.lines.slice(0, 40)).length, 100);
  assert.equal(S.conflictDetails(local, server(local.lines)).canMerge, true);
});

test('notice de conflit : réunion désactivée et explication visible au-delà de 100 lignes', () => {
  const { readFileSync } = require('node:fs');
  const { runInNewContext } = require('node:vm');
  const ts = require('typescript');
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const source = readFileSync(new URL('../../components/cart/account-cart-notice.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  for (const canMerge of [false, true]) {
    const exports = {};
    runInNewContext(js, { exports, require: (name) => name === '@/components/cart/cart-provider'
      ? { useCart: () => ({ accountSync: { status: 'conflict', account: { lines: 60 }, device: { lines: 60 }, canMerge }, resolveConflict() {} }) }
      : name === '@/lib/site-accounts/cart-sync' ? S : require(name) });
    const html = renderToStaticMarkup(React.createElement(exports.AccountCartNotice));
    assert.equal(/<button[^>]*disabled=""[^>]*>Réunir les deux<\/button>/.test(html), !canMerge);
    assert.equal(html.includes('Trop d’articles pour les réunir : gardez l’un des deux paniers.'), !canMerge);
    assert.equal((html.match(/<button/g) ?? []).length, 3);
  }
});

test('geste pendant contrôle ou après 404 : repartir sans articles du compte masqué, garder les nouveaux ajouts', () => {
  const owned = { lines: [line(1)], ack: 7 };
  const m = marker(owned.lines);
  assert.deepEqual(S.cartForEdit(owned, m, null, 'B'), { lines: [], ack: null });
  assert.deepEqual(S.cartForEdit(owned, m, null, null), { lines: [], ack: null });
  assert.deepEqual(S.cartForEdit(owned, m, { hint: 'A', owner: m.owner }, 'B'), { lines: [], ack: null });
  assert.equal(S.cartForEdit(owned, m, { hint: 'A', owner: m.owner }, 'A'), owned);
  assert.equal(S.cartForEdit(owned, null, null, 'B'), owned);
});

test('conflit : marque disparue ou changée avant l’événement storage, aucun choix ne peut appliquer A', () => {
  const pending = { hint: 'H', server: server([line(1)]) };
  const verified = { hint: 'H', owner: 'o1' };
  assert.equal(S.canResolve(pending, verified, 'H', marker([line(1)])), true);
  assert.equal(S.canResolve(pending, verified, 'H', null), false);
  assert.equal(S.canResolve(pending, verified, 'H', marker([], 0, null, 'B')), false);
  assert.equal(S.canResolve(pending, null, 'H', marker([line(1)])), false);
});
test('connexion : une panne d’écriture du nouveau hint ne laisse pas l’ancien identifiant actif', () => {
  const st = memory(); st.setItem(S.HINT_KEY, 'A');
  S.noteLogin({ ...st, setItem() { throw new Error('stockage plein'); } });
  assert.equal(st.getItem(S.HINT_KEY), null);
});

test('réponse en vol : changement ou disparition du propriétaire invalide aussi avant l’événement storage', () => {
  assert.equal(S.isCurrentRequest('H', 'H', 'A', 'A'), true);
  assert.equal(S.isCurrentRequest('H', 'H', 'A', null), false);
  assert.equal(S.isCurrentRequest('H', 'H', 'A', 'B'), false);
  assert.equal(S.isCurrentRequest('H', 'B', 'A', 'A'), false);
});
test('brouillon B déjà vérifié dans un autre onglet : ses nouveaux articles restent éditables sous le même hint', () => {
  const b = { lines: [line(2)], ack: 7 };
  const markedB = { ...marker(b.lines, 1, 7, 'B'), hint: 'session-B' };
  assert.equal(S.cartForEdit(b, markedB, null, 'session-B'), b);
  assert.equal(S.canShowOwnedCart(markedB, null, 'session-B'), true);
  assert.deepEqual(S.cartForEdit(b, markedB, null, 'session-C'), { lines: [], ack: null });
});

test('connexion réelle du panneau : invalider A avant le POST et pendant la lecture tardive du JSON B', async () => {
  const { readFileSync } = require('node:fs');
  const { runInNewContext } = require('node:vm');
  const ts = require('typescript');
  const st = memory(); st.setItem(S.HINT_KEY, 'A');
  let completeJson;
  const json = new Promise((done) => { completeJson = done; });
  const events = [], navigations = [];
  const exports = {};
  const source = readFileSync(new URL('../../components/account/account-panel.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  runInNewContext(js, {
    exports, Event, setTimeout() {}, FormData: class extends Map { constructor() { super([['email', 'b@example.invalid'], ['password', 'phrase-fictive-pour-test']]); } },
    window: { localStorage: st, dispatchEvent: (e) => events.push(e.type), location: { assign: (p) => navigations.push(p) } },
    fetch: async () => { assert.equal(st.getItem(S.HINT_KEY), null, 'A invalidé avant tout changement de cookie'); return { ok: true, json: () => json }; },
    require: (name) => name === 'react' ? { useState: (value) => [value, () => {}], useRef: (current) => ({ current }), useEffect() {} }
      : name === '@/lib/site-accounts/cart-sync' ? S
      : name === 'next/link' ? { default: () => null }
      : name === './turnstile' ? { Turnstile: () => null }
      : name === './account-erasure' ? { AccountErasureForm: () => null } : require(name),
  });
  const tree = exports.AccountPanel({ page: 'connexion', siteKey: '' });
  const findForm = (node) => node?.type === 'form' ? node : (Array.isArray(node?.props?.children) ? node.props.children : [node?.props?.children]).map((child) => child && typeof child === 'object' ? findForm(child) : null).find(Boolean);
  const submitted = findForm(tree).props.onSubmit({ preventDefault() {}, currentTarget: { reset() {} } });
  assert.equal(S.isCurrent('A', st.getItem(S.HINT_KEY)), false);
  assert.deepEqual(events, [S.SESSION_EVENT]);
  completeJson({ status: true }); await submitted;
  assert.ok(st.getItem(S.HINT_KEY)); assert.notEqual(st.getItem(S.HINT_KEY), 'A');
  assert.deepEqual(navigations, ['/compte']);
});

test('fermer son compte, refusé : le panier du compte reprend (revue c3) ; accepté : le brouillon du compte est oublié', async () => {
  const { readFileSync } = require('node:fs');
  const { runInNewContext } = require('node:vm');
  const ts = require('typescript');
  const source = readFileSync(new URL('../../components/account/account-erasure.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  for (const ok of [false, true]) {
    const st = memory(); st.setItem(S.HINT_KEY, 'A');
    const events = [], navigations = [], exports = {};
    runInNewContext(js, {
      exports, Event, setTimeout() {}, FormData: class extends Map { constructor() { super([['password', 'phrase-fictive-pour-test']]); } },
      window: { localStorage: st, dispatchEvent: (e) => events.push(e.type), location: { assign: (p) => navigations.push(p) } },
      fetch: async () => { assert.equal(st.getItem(S.HINT_KEY), null, 'panier du compte arrêté avant l’envoi'); return { ok, json: async () => ok ? { state: 'en_cours', suivi: '/compte/effacement#suivi=x' } : { message: 'refus' } }; },
      require: (name) => name === 'react' ? { useState: (value) => [value, () => {}], useRef: (current) => ({ current }), useEffect() {} }
        : name === '@/lib/site-accounts/cart-sync' ? S : name === 'next/link' ? { default: () => null } : require(name),
    });
    const tree = exports.AccountErasureForm({ twoFactor: false });
    const find = (node) => node?.type === 'form' ? node : (Array.isArray(node?.props?.children) ? node.props.children : [node?.props?.children]).map((c) => c && typeof c === 'object' ? find(c) : null).find(Boolean);
    await find(tree).props.onSubmit({ preventDefault() {}, currentTarget: {} });
    if (ok) { assert.equal(st.getItem(S.HINT_KEY), null); assert.deepEqual(navigations, ['/compte/effacement#suivi=x']); }
    else { assert.ok(st.getItem(S.HINT_KEY), 'refus : le panier du compte reprend'); assert.notEqual(st.getItem(S.HINT_KEY), 'A'); assert.deepEqual(events, [S.SESSION_EVENT, S.SESSION_EVENT]); assert.deepEqual(navigations, []); }
  }
});

test('chargement refusé : relecture bornée qui respecte Retry-After, puis arrêt', () => {
  assert.deepEqual(S.loadRetry(429, '7', 1), { retry: true, delayMs: 7000 });
  assert.deepEqual(S.loadRetry(429, '0', 1), { retry: true, delayMs: 1000 }); // jamais plus vite qu'une seconde
  assert.deepEqual(S.loadRetry(429, '99999', 1), { retry: true, delayMs: 120000 }); // jamais plus de deux minutes
  assert.deepEqual(S.loadRetry(429, 'Wed, 21 Oct 2026 07:28:00 GMT', 2), { retry: true, delayMs: 5000 }); // date non lue : délai d'usine
  assert.deepEqual(S.loadRetry(503, null, 1), { retry: true, delayMs: 2000 });
  assert.deepEqual(S.loadRetry(500, null, 3), { retry: true, delayMs: 15000 });
  assert.deepEqual(S.loadRetry(0, null, 1), { retry: true, delayMs: 2000 }); // réseau
  assert.deepEqual(S.loadRetry(429, '5', S.MAX_LOAD_ATTEMPTS), { retry: false }); // borne atteinte : bouton « Réessayer »
  assert.deepEqual(S.loadRetry(400, null, 1), { retry: false });
  assert.deepEqual(S.loadRetry(403, '3', 1), { retry: false });
});
test('page panier : un chargement refusé n\'affiche jamais « vide »', () => {
  assert.equal(S.cartScreen('unavailable', 0), 'unavailable');
  assert.equal(S.cartScreen('checking', 0), 'loading');
  assert.equal(S.cartScreen('synced', 0), 'empty');
  assert.equal(S.cartScreen('off', 0), 'empty');
  assert.equal(S.cartScreen('unavailable', 2), 'lines');
  assert.equal(S.cartScreen('error', 0), 'empty'); // l'échec d'une sauvegarde ne change pas ce que contient le panier
});

test('pastille « Panier » : non chargé pendant un refus, jamais 0 ; vraiment vide = 0', () => {
  assert.deepEqual(S.cartBadge(true, 'unavailable', 0), { text: '–', label: 'panier non chargé' });
  assert.deepEqual(S.cartBadge(true, 'checking', 0), { text: '…', label: 'chargement' });
  assert.deepEqual(S.cartBadge(false, 'off', 0), { text: '…', label: 'chargement' });
  assert.deepEqual(S.cartBadge(true, 'synced', 0), { text: '0', label: '0 ligne' });
  assert.deepEqual(S.cartBadge(true, 'off', 0), { text: '0', label: '0 ligne' });
  assert.deepEqual(S.cartBadge(true, 'unavailable', 3), { text: '3', label: '3 lignes' });
  assert.deepEqual(S.cartBadge(true, 'synced', 1), { text: '1', label: '1 ligne' });
});
test('« le panier de cet appareil est conservé » : seulement s\'il a des lignes', () => {
  assert.equal(S.deviceKeptSentence(0), '');
  assert.equal(S.deviceKeptSentence(2), 'Le panier de cet appareil est conservé.');
});
