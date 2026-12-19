// Lot E1 (V5.2) : une ligne du panier dont l'article est devenu « Prix sur demande » ou « Temporairement indisponible » (contrat c0v2 ee4a7f8e1, décision de l'Owner du 18/12).
// L'aperçu serveur porte l'état sur la ligne ; le panier et le tiroir le nomment (libellé de l'Owner) avec ce qui reste possible ; la commande est fermée, le devis permis.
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

const ON_REQUEST = refused(A, ["PRICE_WINDOW_UNAVAILABLE"], { commercial_state: "on_request" });
const UNAVAILABLE = refused(B, ["PRICE_WINDOW_UNAVAILABLE"], { commercial_state: "unavailable" });

test("aperçu : la route nomme l'état commercial de l'article servi sur sa ligne (absent quand l'article est vendable)", () => {
  const route = fs.readFileSync(path.join(root, "app/api/site/cart/preview/route.ts"), "utf8");
  assert.match(route, /commercialStateOf\(hit\.item\)/);
  assert.match(route, /commercial_state: state/);
  const types = fs.readFileSync(path.join(root, "lib/site-business/client-types.ts"), "utf8");
  assert.match(types, /commercial_state\?: CommercialState;/);
});

test("tiroir : la ligne dit « Prix sur demande » ou « Temporairement indisponible » et ce qui reste possible ; commande fermée, devis permis", () => {
  const d = drawer({ kind: "ready", preview: preview([ON_REQUEST, UNAVAILABLE]) });
  assert.deepEqual(d.prices, ["Prix sur demande", "Temporairement indisponible"], "la cellule du prix porte le libellé de l'état");
  const problems = byTestId(d.tree, "drawer-line-problem").map(text);
  assert.deepEqual(problems, ["Prix sur demande : demandez un devis pour cet article.", "Temporairement indisponible : commande impossible, devis possible."]);
  assert.doesNotMatch(text(d.tree), /Prix non disponible/, "jamais le libellé générique pour un état décidé");
  assert.equal(byTestId(d.tree, "drawer-order").length, 0, "commande fermée");
  assert.equal(byTestId(d.tree, "drawer-quote").length, 1, "devis permis");
});

test("panier : la ligne porte le libellé de l'état et le message ; le devis reste permis (quoteAllowed), la commande non", () => {
  const S = load("components/cart/cart-summary.tsx", { react: { ...React, useEffect() {}, useMemo: (f) => f() }, "next/link": "a" });
  const tree = S.CartLines({ lines: [A, B], preview: preview([ON_REQUEST, UNAVAILABLE]), loading: false, editable: false });
  const lines = byTestId(tree, "cart-line").map(text);
  assert.match(lines[0], /Prix sur demande : demandez un devis pour cet article\./);
  assert.match(lines[1], /Temporairement indisponible : commande impossible, devis possible\./);
  for (const l of lines) assert.doesNotMatch(l, /prix non disponible/i);
  const p = preview([ON_REQUEST, UNAVAILABLE]);
  assert.equal(realPreview.quoteAllowed(p), true, "devis permis");
  assert.equal(p.accepted, false, "commande fermée");
});

test("sans état (génération d'avant la clé, ou article vendable devenu sans prix), rien ne change : « Prix non disponible »", () => {
  const d = drawer({ kind: "ready", preview: preview([refused(A, ["PRICE_WINDOW_UNAVAILABLE"]), refused(B, ["PRICE_WINDOW_UNAVAILABLE"])]) });
  assert.deepEqual(d.prices, ["Prix non disponible", "Prix non disponible"]);
});
