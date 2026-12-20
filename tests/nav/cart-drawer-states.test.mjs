// Tiroir du panier (03 UX-C14/C15, 02 §9.2, audit B06) : « sur devis », prix indisponible, refus, panne et vérification en cours sont des états
// DISTINCTS ; jamais « Sur devis » ni « Selon devis » pour une panne ou un refus ; un aperçu qui ne correspond plus aux lignes n'est pas un prix confirmé.
// Aucun serveur, aucun catalogue ; données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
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

function nodes(tree, predicate) {
  const found = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node.type === "function") return visit(node.type(node.props));
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
}
const text = (node) => {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (typeof node.type === "function") return text(node.type(node.props));
  return React.Children.toArray(node.props?.children).map(text).join("");
};
const byTestId = (tree, id) => nodes(tree, (n) => n.props?.["data-testid"] === id);

const line = (key, coloris, quantity = 1) => ({ public_item_key: key, variant_axes: { coloris }, quantity, family_name: `Famille ${key.slice(-1)}`, family_slug: "famille-inventee", axes: [{ label: "Coloris", value: coloris }] });
const A = line("PI-00000000A", "rouge", 2);
const B = line("PI-00000000B", "vert", 1);
const priced = (l, unit, total) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: true, error_codes: [], superseded_by: {}, selection: { rate_id: "r1", unit_amount: unit, currency: "EUR", tax_basis_or_status: "HT", valid_until_utc: null }, line_total: total });
const refused = (l, codes, extra = {}) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: false, error_codes: codes, superseded_by: {}, selection: null, line_total: null, ...extra });
// Comme le serveur (lib/site-business/validate.ts) : aucun total ni devise dès qu'une ligne n'est pas chiffrée.
const preview = (pls, total = null) => { const all = pls.every((p) => p.accepted); return { persistence: "NONE", catalogue_sequence: 9, instant_utc: "2026-12-13T00:00:00Z", accepted: all, outcome: all ? "SELECTED" : "PARTIAL", error_codes: [], lines: pls, currency: all ? "EUR" : null, total_amount: all ? total : null }; };

const realPreview = load("components/cart/use-cart-preview.ts", {
  "@/components/cart/cart-provider": { useCart: () => assert.fail("hook non appelé ici") },
  "@/components/site/api": { previewCart: () => assert.fail("pas de réseau") },
});

function drawer(state, lines = [A, B], stale = false) {
  let refreshed = 0;
  const mod = load("components/cart/cart-drawer.tsx", {
    react: { ...React, useEffect() {}, useRef: (current) => ({ current }), useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}] },
    "next/link": "a",
    "next/navigation": { usePathname: () => "/" },
    "@/components/cart/cart-provider": { CART_ADDED_EVENT: "x", CartCount: () => null, MAX_QUANTITY: 1000000, useCart: () => ({ setQuantity() {}, remove() {}, add() {} }) },
    "@/components/cart/use-cart-preview": { ...realPreview, useCartPreview: () => ({ state, lines, stale, refresh: () => { refreshed += 1; } }) },
    "@/components/site/api": { previewCart: () => assert.fail("pas de réseau") },
    "@/components/cart/use-line-images": { useLineImages: () => ({}) },
    "@/components/site/media-image": { MediaImage: () => null },
  });
  assert.equal(typeof mod.DrawerBody, "function", "DrawerBody exporté pour être vérifié");
  const tree = mod.DrawerBody({ onClose() {} });
  return { tree, prices: byTestId(tree, "drawer-line-price").map(text), total: text(byTestId(tree, "drawer-total")[0]), refreshed: () => refreshed };
}

test("panne réseau, 503 ou refus global : ni « Sur devis » ni « Selon devis », Réessayer relance l'aperçu, aucune suite de commande", () => {
  for (const state of [{ kind: "network" }, { kind: "unavailable", code: "CATALOG_UNAVAILABLE" }, { kind: "refused", status: 422, codes: ["CATALOG_UNSAFE"] }]) {
    const d = drawer(state);
    assert.doesNotMatch(text(d.tree), /Sur devis|Selon devis/, `${state.kind} : tout le tiroir`);
    assert.equal(d.prices.length, 2, "un montant par ligne");
    for (const p of d.prices) assert.doesNotMatch(p, /devis/i, `${state.kind} : « ${p} »`);
    assert.doesNotMatch(d.total, /devis/i, `${state.kind} : total « ${d.total} »`);
    assert.equal(byTestId(d.tree, "drawer-order").length, 0);
    assert.equal(byTestId(d.tree, "drawer-quote").length, 0);
    const retry = byTestId(d.tree, "drawer-retry");
    assert.equal(retry.length, 1, `${state.kind} : bouton Réessayer`);
    retry[0].props.onClick();
    assert.equal(d.refreshed(), 1);
  }
});

test("vrai « sur devis » (QUOTE_ONLY) dans un panier mixte : la ligne dit « Sur devis » ; le total, que le serveur ne donne pas, n'est ni inventé ni « Selon devis », il dit combien de lignes sont chiffrées ; devis possible, pas de commande", () => {
  const p = preview([refused(A, ["QUOTE_ONLY"]), priced(B, "10.00", "10.00")], "10.00");
  const d = drawer({ kind: "ready", preview: p });
  assert.match(d.prices[0], /Sur devis/);
  assert.match(d.prices[1], /10,00/);
  assert.doesNotMatch(d.total, /Selon devis/);
  assert.match(d.total, /1 sur 2/);
  // Décision (b) d'EC (recette visuelle du 13/12, accord du 14/12 pour cette assertion) : le total des lignes chiffrées est celui du récapitulatif, même montant et même base.
  const { TaxTotals } = load("components/cart/tax-totals.tsx", { react: { ...React, useMemo: (f) => f() } });
  const recap = TaxTotals({ preview: p, commerce: { ready: true, sequence: 1, tax_rate: "20.00", delivery: { label: "Livraison sur rendez-vous", amount_ht: "45.00" }, payment: {}, privacy: { version: "p", text: "x" }, cgv_version: "c" } });
  assert.equal(recap.props["data-testid"], "tax-totals", "récapitulatif HT");
  const recapLines = text(byTestId(recap, "total-ht-lines")[0]);
  assert.match(recapLines, /10,00/);
  assert.ok(d.total.includes(`${recapLines} HT`), `tiroir « ${d.total} » ≠ récapitulatif « ${recapLines} » HT`);
  assert.equal(byTestId(d.tree, "drawer-order").length, 0, "jamais de commande non chiffrée");
  assert.equal(byTestId(d.tree, "drawer-quote").length, 1);
});

test("prix indisponible (PRICE_WINDOW_UNAVAILABLE) ≠ « sur devis » ; sous le minimum, le minimum est nommé", () => {
  let d = drawer({ kind: "ready", preview: preview([refused(A, ["PRICE_WINDOW_UNAVAILABLE"]), priced(B, "10.00", "10.00")], "10.00") });
  assert.match(d.prices[0], /Prix non disponible/);
  assert.doesNotMatch(d.prices[0], /devis/i);
  d = drawer({ kind: "ready", preview: preview([refused(A, ["PRICE_WINDOW_UNAVAILABLE"], { minimum_quantity: 5 }), priced(B, "10.00", "10.00")], "10.00") });
  assert.match(text(d.tree), /minimum : 5 pièces/);
  assert.equal(byTestId(d.tree, "drawer-order").length, 0);
});

test("ligne refusée (article retiré) : la cause est dite, ni « Sur devis » ni devis ni commande", () => {
  const d = drawer({ kind: "ready", preview: preview([refused(A, ["ITEM_RETIRED"]), priced(B, "10.00", "10.00")], "10.00") });
  assert.doesNotMatch(d.prices[0], /devis/i);
  assert.match(text(d.tree), /retiré du catalogue/);
  assert.equal(byTestId(d.tree, "drawer-order").length, 0);
  assert.equal(byTestId(d.tree, "drawer-quote").length, 0);
});

test("tout chiffré et accepté : montants et total avec base, commande possible", () => {
  const d = drawer({ kind: "ready", preview: { ...preview([priced(A, "5.00", "10.00"), priced(B, "10.00", "10.00")], "20.00"), accepted: true } });
  assert.match(d.prices[0], /10,00/);
  assert.match(d.total, /20,00/);
  assert.doesNotMatch(d.total, /sur 2/);
  assert.equal(byTestId(d.tree, "drawer-order").length, 1);
});

test("vérification en cours : ni montant ni total ni suite", () => {
  const d = drawer({ kind: "loading" });
  for (const p of d.prices) assert.match(p, /Vérification/);
  assert.match(d.total, /Vérification des prix/);
  assert.equal(byTestId(d.tree, "drawer-order").length, 0);
});

test("aperçu qui ne correspond plus aux lignes (quantité changée, ligne retirée) : jamais montré comme prix confirmé", () => {
  const p = preview([priced(A, "5.00", "10.00"), priced(B, "10.00", "10.00")], "20.00");
  assert.equal(realPreview.previewMatches(p, [A, B]), true);
  assert.equal(realPreview.previewMatches(p, [{ ...A, quantity: 3 }, B]), false, "quantité changée");
  assert.equal(realPreview.previewMatches(p, [B]), false, "ligne retirée");
  assert.equal(realPreview.previewMatches(p, [B, A]), false, "ordre différent");
  assert.equal(realPreview.previewMatches(p, [{ ...A, variant_axes: { coloris: "bleu" } }, B]), false, "autre variante");
});

test("rappel d'accessoires : un double clic sur « Ajouter aussi » n'ajoute qu'une fois (B06)", async () => {
  const values = [];
  let cursor = 0;
  const react = { ...React, useEffect() {}, useRef: (current) => { const i = cursor++; if (!(i in values)) values[i] = { current }; return values[i]; }, useState(initial) {
    const i = cursor++;
    if (!(i in values)) values[i] = typeof initial === "function" ? initial() : initial;
    return [values[i], (next) => { values[i] = typeof next === "function" ? next(values[i]) : next; }];
  } };
  const added = [];
  let release;
  const answer = new Promise((r) => { release = r; });
  const mod = load("components/cart/cart-drawer.tsx", {
    react,
    "next/link": "a",
    "next/navigation": { usePathname: () => "/" },
    "@/components/cart/cart-provider": { CART_ADDED_EVENT: "x", CartCount: () => null, MAX_QUANTITY: 1000000, useCart: () => ({ add: (l) => added.push(l) }) },
    "@/components/cart/use-cart-preview": { ...realPreview, useCartPreview: () => ({ state: { kind: "loading" }, lines: [], stale: false, refresh() {} }) },
    "@/components/site/api": { previewCart: () => answer },
    "@/components/cart/use-line-images": { useLineImages: () => ({}) },
    "@/components/site/media-image": { MediaImage: () => null },
  });
  const draft = line("PI-00000000C", "noir", 5);
  const recall = { added: { text: "Banc", amount: null, image_sha256: null }, suggestions: [{ name: "Housse", image_sha256: null, price: null, draft }] };
  cursor = 0;
  const tree = mod.RecallBody({ recall, onClose() {} });
  const button = byTestId(tree, "recall-add")[0];
  button.props.onClick();
  button.props.onClick();
  release({ status: 200, network: false, json: { catalogue_sequence: 9, lines: [{ ...priced(draft, "1.00", "5.00") }] } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(added.length, 1, "une seule ligne ajoutée");
});
