// « Demander un devis » depuis le panier ou le tiroir (relecture EC) : si la copie dans le brouillon est refusée (plus de 200 lignes), pas de navigation vers /devis
// sur l'ancien brouillon ; le refus est dit sur place et le tiroir reste ouvert. Aucun serveur ; données inventées.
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
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
}
const byTestId = (tree, id) => nodes(tree, (n) => n.props?.["data-testid"] === id);
const text = (node) => {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return React.Children.toArray(node.props?.children).map(text).join("");
};
function hooks() {
  const values = [];
  let cursor = 0;
  const react = { ...React, useEffect() {}, useRef: (current) => { const i = cursor++; if (!(i in values)) values[i] = { current }; return values[i]; }, useState(initial) {
    const i = cursor++;
    if (!(i in values)) values[i] = typeof initial === "function" ? initial() : initial;
    return [values[i], (next) => { values[i] = typeof next === "function" ? next(values[i]) : next; }];
  } };
  return { react, reset: () => { cursor = 0; } };
}
const line = (key, quantity = 1) => ({ public_item_key: key, variant_axes: { coloris: "rouge" }, quantity, family_name: "Banc inventé", family_slug: "banc-invente", axes: [] });
const CART = [line("PI-00000000A")];
const preview = { persistence: "NONE", catalogue_sequence: 10, instant_utc: "x", accepted: false, outcome: "PARTIAL", error_codes: [], currency: null, total_amount: null,
  lines: [{ public_item_key: "PI-00000000A", variant_axes: { coloris: "rouge" }, quantity: 1, accepted: false, error_codes: ["QUOTE_ONLY"], superseded_by: {}, selection: null, line_total: null }] };
const click = () => { const e = { prevented: false, preventDefault() { this.prevented = true; } }; return e; };

for (const accepted of [false, true]) {
  test(`panier : startQuote ${accepted ? "accepte → navigation" : "refuse → aucune navigation, refus dit sur place"}`, () => {
    const h = hooks();
    const started = [];
    const mod = load("components/cart/cart-view.tsx", {
      react: h.react,
      "next/link": "a",
      "@/components/cart/account-cart-notice": { AccountCartNotice: () => null },
      "@/components/cart/cart-provider": { useCart: () => ({ ready: true, ackSequence: 9, acknowledge() {}, setQuantity() {}, remove() {}, accountSync: { status: "off" } }) },
      "@/lib/site-accounts/cart-sync": { cartScreen: () => "cart" },
      "@/components/cart/cart-summary": { CartLines: () => null, PreviewProblem: () => null, StaleBanner: () => null },
      "@/components/cart/tax-totals": { TaxTotals: () => null },
      "@/components/cart/use-cart-preview": { quoteAllowed: () => true, useCartPreview: () => ({ state: { kind: "ready", preview }, lines: CART, stale: false, refresh() {} }) },
      "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind: "loading" }, needsReconfirm: false }) },
      "@/components/checkout/quote-draft": { QUOTE_REFUSED: "Rien n’a été envoyé au devis : une demande compte 200 lignes au plus.", startQuote: (l, seq) => { started.push([l, seq]); return accepted; } },
      "@/components/cart/use-line-images": { useLineImages: () => ({}) },
    });
    h.reset();
    const e = click();
    byTestId(mod.CartView(), "go-quote")[0].props.onClick(e);
    assert.equal(e.prevented, !accepted);
    // P2-3 PARCOURS : les lignes du panier et la génération VUE par le client (ackSequence 9), jamais celle de l'aperçu (10).
    assert.deepEqual(started, [[CART, 9]]);
    h.reset();
    const refusal = byTestId(mod.CartView(), "quote-refused");
    assert.equal(refusal.length, accepted ? 0 : 1);
    if (!accepted) assert.match(text(refusal[0]), /200 lignes au plus/);
  });

  test(`tiroir : startQuote ${accepted ? "accepte → navigation, tiroir fermé" : "refuse → aucune navigation, tiroir ouvert, refus dit"}`, () => {
    const h = hooks();
    const started = [];
    let closed = 0;
    const mod = load("components/cart/cart-drawer.tsx", {
      react: h.react,
      "next/link": "a",
      "next/navigation": { usePathname: () => "/" },
      "@/components/cart/cart-provider": { CART_ADDED_EVENT: "x", CartCount: () => null, MAX_QUANTITY: 1000000, useCart: () => ({ setQuantity() {}, remove() {}, add() {}, ackSequence: 9 }) },
      "@/components/cart/use-cart-preview": { quoteAllowed: () => true, useCartPreview: () => ({ state: { kind: "ready", preview }, lines: CART, stale: false, refresh() {} }) },
      "@/components/site/api": { previewCart: () => assert.fail("pas de réseau") },
      "@/components/site/media-image": { MediaImage: () => null },
      "@/components/checkout/quote-draft": { QUOTE_REFUSED: "Rien n’a été envoyé au devis : une demande compte 200 lignes au plus.", startQuote: (l, seq) => { started.push([l, seq]); return accepted; } },
      "@/components/cart/use-line-images": { useLineImages: () => ({}) },
    });
    h.reset();
    const e = click();
    byTestId(mod.DrawerBody({ onClose: () => { closed += 1; } }), "drawer-quote")[0].props.onClick(e);
    assert.equal(e.prevented, !accepted);
    // P2-3 PARCOURS : les lignes du panier et la génération VUE par le client (ackSequence 9), jamais celle de l'aperçu (10).
    assert.deepEqual(started, [[CART, 9]]);
    assert.equal(closed, accepted ? 1 : 0);
    h.reset();
    const refusal = byTestId(mod.DrawerBody({ onClose() {} }), "quote-refused");
    assert.equal(refusal.length, accepted ? 0 : 1);
  });
}
