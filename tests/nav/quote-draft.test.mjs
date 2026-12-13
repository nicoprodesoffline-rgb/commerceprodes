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
  assert.deepEqual(first, { draft: { ack_sequence: 7, lines: [A, B], refs: [] }, added: 2, skipped: 0 });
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

test("le module du brouillon n'importe ni l'aperçu de prix ni l'API du panier", () => {
  const src = fs.readFileSync(path.join(root, "components/checkout/quote-draft.ts"), "utf8");
  assert.doesNotMatch(src, /useCart\(|previewCart|localStorage/);
});

test("startQuote : refuse sans rien écrire (vide, forme non exacte, doublon) ; sinon remplace le brouillon ; le panier n'est jamais lu ni écrit", () => {
  const session = new Map();
  const events = [];
  const cartKey = "prodes_cart";
  const before = globalThis.window;
  globalThis.window = {
    sessionStorage: { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => session.set(k, String(v)), removeItem: (k) => session.delete(k) },
    get localStorage() { throw new Error("le brouillon de devis ne touche pas au panier (localStorage)"); },
    dispatchEvent: (e) => events.push(e.type),
    addEventListener() {}, removeEventListener() {},
  };
  try {
    assert.equal(Q.startQuote([], 5), false);
    assert.equal(Q.startQuote([{ ...A, public_item_key: "pas-une-cle" }], 5), false);
    assert.equal(Q.startQuote([A, { ...A, quantity: 4 }], 5), false);
    assert.equal(session.size, 0, "aucun refus n'écrit");
    assert.equal(events.length, 0);

    session.set(Q.QUOTE_DRAFT_KEY, JSON.stringify({ ack_sequence: 1, lines: [B], refs: [{ family_slug: "abri", family_name: "Abri" }] }));
    assert.equal(Q.startQuote([A, A_BLEU], 6), true);
    assert.deepEqual(JSON.parse(session.get(Q.QUOTE_DRAFT_KEY)), { ack_sequence: 6, lines: [A, A_BLEU], refs: [] }, "remplace lignes et références (V5 ajouter(true))");
    assert.deepEqual(events, ["prodes:quote-draft"]);
    assert.equal(session.has(cartKey), false);
  } finally {
    globalThis.window = before;
  }
});
