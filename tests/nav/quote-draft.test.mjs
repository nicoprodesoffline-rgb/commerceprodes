// Brouillon de devis (V5, 03 UX-C16) : copie contrôlée de lignes exactes, distincte du panier. Aucun serveur ; données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function load(file, stubs) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    const localRequire = (name) => {
      if (name in stubs) return stubs[name];
      if (name.startsWith("@/")) {
        const base = path.join(root, name.slice(2));
        const found = [`${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f));
        if (!found) throw new Error(`module introuvable : ${name}`);
        return read(found);
      }
      return require(name);
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  }
  return read(path.join(root, file));
}

const cartProvider = load("components/cart/cart-provider.tsx", {});
const { lineIdentity } = cartProvider;
const Q = load("components/checkout/quote-draft.ts", {});

const line = (key, coloris, quantity = 1) => ({ public_item_key: key, variant_axes: { coloris }, quantity, family_name: "Banc inventé", family_slug: "banc-invente", axes: [{ label: "Coloris", value: coloris }] });
const A = line("PI-00000000A", "rouge", 2);
const A_BLEU = line("PI-00000000A", "bleu", 1);
const B = line("PI-00000000B", "vert", 5);

test("fiche → brouillon : remplace lignes et références, garde la génération vue, ne garde ni prix ni coordonnées", () => {
  const d = Q.replacedWith([A, B], 42);
  assert.deepEqual(d, { ack_sequence: 42, lines: [A, B], refs: [] });
  assert.notEqual(d.lines[0], A, "copie, pas l'objet de l'appelant");
  assert.deepEqual(Object.keys(d).sort(), ["ack_sequence", "lines", "refs"]);
});

test("fiche → brouillon : rien n'est écrit si la liste est vide, mal formée ou porte deux fois la même identité", () => {
  assert.equal(Q.replacedWith([], 42), null);
  assert.equal(Q.replacedWith([{ ...A, quantity: 0 }], 42), null);
  assert.equal(Q.replacedWith([A, { ...A, quantity: 3 }], 42), null, "même article + mêmes axes : refus, jamais une addition implicite");
  assert.deepEqual(Q.replacedWith([A, A_BLEU], 42).lines.length, 2, "deux variantes du même article restent deux lignes");
  assert.equal(Q.replacedWith([A], Number.NaN), null);
});

test("« Reprendre mon panier » : brouillon vide → copie ; sinon seules les identités absentes s'ajoutent, sans addition ni écrasement", () => {
  const empty = Q.parseQuoteDraft(null);
  const first = Q.withCartCopied(empty, [A, B], 7);
  assert.deepEqual(first, { draft: { ack_sequence: 7, lines: [A, B], refs: [] }, added: 2, skipped: 0, tooMany: false });
  const edited = { ...first.draft, lines: [{ ...A, quantity: 9 }], refs: [{ family_slug: "abri-invente", family_name: "Abri inventé" }] };
  const again = Q.withCartCopied(edited, [A, A_BLEU, B], 8);
  assert.equal(again.added, 2);
  assert.equal(again.skipped, 1);
  assert.equal(again.draft.lines[0].quantity, 9, "la quantité saisie dans le brouillon n'est pas additionnée à celle du panier");
  assert.deepEqual(again.draft.lines.map(lineIdentity), [A, A_BLEU, B].map(lineIdentity));
  assert.deepEqual(again.draft.refs, edited.refs, "les références indicatives restent");
  assert.equal(again.draft.ack_sequence, 7, "la génération déjà vue reste celle du brouillon");
});

test("lecture du stockage : illisible → vide ; doublons et entrées invalides écartés ; aucun champ étranger conservé", () => {
  assert.deepEqual(Q.parseQuoteDraft("{"), Q.EMPTY_QUOTE_DRAFT);
  const raw = JSON.stringify({ ack_sequence: 3, lines: [A, A, { ...B, public_item_key: "X" }], refs: [{ family_slug: "Mauvais Slug", family_name: "x" }, { family_slug: "abri", family_name: "Abri" }], email: "a@b.c", total: "12.00" });
  assert.deepEqual(Q.parseQuoteDraft(raw), { ack_sequence: 3, lines: [A], refs: [{ family_slug: "abri", family_name: "Abri" }] });
});

test("le module du brouillon n'importe ni l'aperçu de prix ni l'API du panier, et n'écrit jamais dans le stockage du panier", () => {
  const src = fs.readFileSync(path.join(root, "components/checkout/quote-draft.ts"), "utf8");
  assert.doesNotMatch(src, /useCart\(|previewCart|localStorage\.(setItem|removeItem|clear)/);
  assert.deepEqual([...src.matchAll(/localStorage\.getItem\(([^)]*)\)/g)].map((m) => m[1]), ["HINT_KEY"], "seule lecture : l'indice de connexion");
});

const { HINT_KEY, SESSION_EVENT } = load("lib/site-accounts/cart-sync.ts", {});

/** Fenêtre de test : un sessionStorage (refusable), un localStorage où seul l'indice de connexion se lit, des événements. Module rechargé = page rechargée. */
function browser({ quota = false } = {}) {
  const session = new Map();
  const local = new Map();
  const listeners = new Map();
  const events = [];
  const win = {
    sessionStorage: {
      getItem: (k) => session.get(k) ?? null,
      setItem: (k, v) => { if (win.quota) { const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; } session.set(k, String(v)); },
      removeItem: (k) => session.delete(k),
    },
    localStorage: {
      getItem: (k) => { assert.equal(k, HINT_KEY, "le brouillon ne lit que l'indice de connexion"); return local.get(k) ?? null; },
      setItem: () => assert.fail("le brouillon n'écrit jamais dans localStorage"),
      removeItem: () => assert.fail("le brouillon n'efface jamais localStorage"),
    },
    quota,
    dispatchEvent: (e) => { events.push(e.type); for (const f of listeners.get(e.type) ?? []) f(e); },
    addEventListener: (t, f) => listeners.set(t, [...(listeners.get(t) ?? []), f]),
    removeEventListener: (t, f) => listeners.set(t, (listeners.get(t) ?? []).filter((g) => g !== f)),
  };
  return { win, session, local, events, page: () => load("components/checkout/quote-draft.ts", {}) };
}
function within(b, run) {
  const before = globalThis.window;
  globalThis.window = b.win;
  try { return run(); } finally { globalThis.window = before; }
}

test("startQuote : refuse sans rien écrire (vide, forme non exacte, doublon, plus de 200 lignes) ; sinon remplace le brouillon ; le panier n'est jamais lu ni écrit", () => {
  const b = browser();
  within(b, () => {
    const P = b.page();
    assert.equal(P.startQuote([], 5), false);
    assert.equal(P.startQuote([{ ...A, public_item_key: "pas-une-cle" }], 5), false);
    assert.equal(P.startQuote([A, { ...A, quantity: 4 }], 5), false);
    const many = Array.from({ length: 201 }, (_, i) => line(`PI-${String(i).padStart(9, "0")}`, "rouge"));
    assert.equal(P.startQuote(many, 5), false, "201 lignes : refus (C0 : 200 au plus)");
    assert.equal(P.startQuote(many.slice(0, 200), 5), true, "200 lignes : accepté");
    b.session.clear(); b.events.length = 0;

    b.session.set(P.QUOTE_DRAFT_KEY, JSON.stringify({ hint: null, ack_sequence: 1, lines: [B], refs: [{ family_slug: "abri", family_name: "Abri" }] }));
    assert.equal(P.startQuote([A, A_BLEU], 6), true);
    assert.deepEqual(P.readQuoteDraft(), { ack_sequence: 6, lines: [A, A_BLEU], refs: [] }, "remplace lignes et références (V5 ajouter(true))");
    assert.deepEqual(b.events, ["prodes:quote-draft"]);
  });
});

test("B : recopie champ par champ, aucun champ apporté par l'appelant n'est stocké (unit_amount, total, email)", () => {
  const b = browser();
  within(b, () => {
    const P = b.page();
    const priced = { ...A, unit_amount: "12.00", line_total: "24.00", email: "x@example.invalid", axes: [{ label: "Coloris", value: "rouge", prix: "12" }], variant_axes: { coloris: "rouge" } };
    assert.equal(P.startQuote([priced], 3), true);
    const raw = b.session.get(P.QUOTE_DRAFT_KEY);
    assert.doesNotMatch(raw, /unit_amount|line_total|email|prix|12\.00/);
    assert.deepEqual(JSON.parse(raw).lines[0], A);
    b.session.set(P.QUOTE_DRAFT_KEY, JSON.stringify({ hint: null, ack_sequence: 3, lines: [priced], refs: [{ family_slug: "abri", family_name: "Abri", prix: "9" }] }));
    assert.deepEqual(P.readQuoteDraft(), { ack_sequence: 3, lines: [A], refs: [{ family_slug: "abri", family_name: "Abri" }] }, "même à la relecture d'un stockage altéré");
  });
});

test("A : connexion, déconnexion ou session finie (indice changé) → brouillon vide, ici comme dans un autre onglet", () => {
  const b = browser();
  within(b, () => {
    b.local.set(HINT_KEY, "session-1");
    const P = b.page();
    assert.equal(P.startQuote([A], 3), true);
    assert.equal(P.readQuoteDraft().lines.length, 1);
    b.local.delete(HINT_KEY); // déconnexion ou session finie
    assert.deepEqual(P.readQuoteDraft(), P.EMPTY_QUOTE_DRAFT, "plus de session : brouillon vide");
    b.local.set(HINT_KEY, "session-2"); // autre connexion
    assert.deepEqual(P.readQuoteDraft(), P.EMPTY_QUOTE_DRAFT, "autre session : jamais le brouillon de la précédente");
    // Onglet ouvert sur /devis : l'événement de session de cet onglet, ou « storage » venu d'un autre, efface aussi le stockage.
    b.local.set(HINT_KEY, "session-2");
    assert.equal(P.startQuote([A], 3), true);
    const stop = P.subscribeQuoteDraft(() => {});
    b.win.dispatchEvent({ type: SESSION_EVENT });
    assert.equal(b.session.has(P.QUOTE_DRAFT_KEY), false, "effacé à l'événement de session");
    assert.equal(P.startQuote([A], 3), true);
    b.win.dispatchEvent({ type: "storage", key: "autre-cle" });
    assert.equal(b.session.has(P.QUOTE_DRAFT_KEY), true, "une autre clé ne touche pas au brouillon");
    b.win.dispatchEvent({ type: "storage", key: HINT_KEY });
    assert.equal(b.session.has(P.QUOTE_DRAFT_KEY), false, "effacé quand un autre onglet change la session");
    stop();
  });
});

test("P2-1 : écriture refusée (quota) → la mémoire fait foi, jamais l'ancien brouillon, ni maintenant ni après rechargement", () => {
  const b = browser();
  within(b, () => {
    const P = b.page();
    assert.equal(P.startQuote([B], 1), true);
    b.win.quota = true;
    assert.equal(P.startQuote([A], 2), true);
    assert.deepEqual(P.readQuoteDraft().lines, [A], "le nouveau brouillon, pas l'ancien B");
    assert.equal(b.session.has(P.QUOTE_DRAFT_KEY), false, "l'ancien brouillon stocké est retiré");
    const reloaded = b.page();
    assert.deepEqual(reloaded.readQuoteDraft(), reloaded.EMPTY_QUOTE_DRAFT, "après rechargement : vide, jamais B");
  });
});

test("P2-2 : quantité du brouillon au-delà de 1 000 000, nulle ou non entière → refusée, rien ne change", () => {
  const d = Q.replacedWith([A], 1);
  assert.equal(Q.withQuantity(d, 0, 1000001), null);
  assert.equal(Q.withQuantity(d, 0, 0), null);
  assert.equal(Q.withQuantity(d, 0, 2.5), null);
  assert.equal(Q.withQuantity(d, 3, 2), null, "ligne absente");
  assert.equal(Q.withQuantity(d, 0, 1000000).lines[0].quantity, 1000000);
});

test("P2-3 et C : la copie du panier garde la génération la plus ancienne ; au-delà de 200 lignes rien n'est copié", () => {
  const d = Q.replacedWith([A], 9);
  assert.equal(Q.withCartCopied(d, [B], 7).draft.ack_sequence, 7, "panier vu plus tôt : sa génération, pour forcer la reconfirmation");
  assert.equal(Q.withCartCopied(d, [B], 12).draft.ack_sequence, 9, "brouillon vu plus tôt : la sienne");
  const many = Array.from({ length: 200 }, (_, i) => line(`PI-${String(i).padStart(9, "0")}`, "rouge"));
  const r = Q.withCartCopied(d, many, 9);
  assert.equal(r.tooMany, true);
  assert.equal(r.added, 0);
  assert.equal(r.draft, d, "brouillon inchangé");
});
