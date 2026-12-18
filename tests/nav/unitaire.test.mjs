// La Factory publie l'unité de l'axe « conditionnement » avec la valeur « Unitaire » : un article à l'unité n'est jamais dit ni chiffré comme un lot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const root = new URL("../../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8");
function load(file, stubs = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("require", "module", "exports", code)((name) => {
    if (name in stubs) return stubs[name];
    const local = name.startsWith("@/") ? name.slice(2) : name.startsWith(".") ? new URL(name, new URL(file, root)).pathname.slice(root.pathname.length) : null;
    if (local !== null && local.endsWith(".json")) return JSON.parse(read(local));
    if (local !== null) {
      const found = [".ts", ".tsx", ""].map((ext) => local + ext).find((candidate) => existsSync(new URL(candidate, root)));
      assert.ok(found, `Module introuvable : ${name}`);
      return load(found, stubs);
    }
    return require(name);
  }, module, module.exports);
  return module.exports;
}
const { lotValue } = load("lib/site-catalog/conditionnement.ts");
const axes = (value) => ({ conditionnement: value });
const tier = (min, max, amount) => ({ tier_quantity: min, quantity_min: min, quantity_max: max, validity_label: null, selected: true, error_codes: [], rate_id: `r${min}`, unit_amount: amount, currency: "EUR", tax_basis_or_status: "HT" });
const ROWS = [tier(1, 21, "10.00"), tier(22, null, "9.00")];
const flat = (html) => html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'").replace(/\s/g, " ");

test("l'aide partagée : « Unitaire » et « à l'unité » sont l'unité, quelle que soit la casse ou les espaces ; un lot reste un lot", () => {
  for (const unit of ["Unitaire", "unitaire", " UNITAIRE ", "à l'unité", "À l'unité"]) assert.equal(lotValue(axes(unit)), null, unit);
  for (const lot of ["Lot de 10", "3 achetés + 1 offert", "Boîte"]) assert.equal(lotValue(axes(lot)), lot);
  assert.equal(lotValue({}), null);
  assert.equal(lotValue(undefined), null);
});

/** La fiche avec la réponse du serveur pour 10 articles (états : variante, quantité, aperçu). */
function fiche(value) {
  const values = [], setters = [];
  let cursor = 0;
  const react = { ...React, useEffect() {}, useId: () => "t", useRef: (current) => ({ current }), useState(initial) {
    const index = cursor++;
    if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
    setters[index] = (next) => { values[index] = typeof next === "function" ? next(values[index]) : next; };
    return [values[index], setters[index]];
  } };
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", {
    react, "next/link": "a", "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, useCart: () => ({ add() {}, lines: [] }) },
    "@/components/site/api": { previewCart() { assert.fail("aucune requête"); } },
    "@/components/product/variant-selector": { VariantSelector: () => null },
  });
  const props = { familyName: "Potelet inventé", familySlug: "potelet-invente", schema: [], initialQuantity: "10",
    items: [{ public_item_key: "PI-1", variant_axes: axes(value), axes: [], image_sha256: null, rows: ROWS }] };
  const render = () => { cursor = 0; return FamilyBuyBox(props); };
  render();
  setters[2]({ state: "line", key: "PI-1", quantity: 10, sequence: 1, line: { public_item_key: "PI-1", quantity: 10, accepted: true, error_codes: [],
    selection: { rate_id: "r1", unit_amount: "10.00", tax_basis_or_status: "HT" }, line_total: "100.00" } });
  return flat(renderToStaticMarkup(render()));
}

test("fiche : un article « Unitaire » est à l'unité partout — libellé, total, prochain palier, tableau", () => {
  const html = fiche("Unitaire");
  assert.match(html, />Prix unitaire</);
  assert.doesNotMatch(html, /Prix du conditionnement|price-pack|chacun|× Unitaire/);
  assert.match(html, /Pour 10 ?: <strong>/);
  assert.match(html, /Prochain palier : dès 22 unités - [^<]*chacun\./);
});

test("fiche : un lot reste un lot", () => {
  const html = fiche("Lot de 10");
  assert.match(html, />Prix du conditionnement</);
  assert.match(html, /data-testid="price-pack">Lot de 10</);
  assert.match(html, /Pour 10 × Lot de 10/);
  assert.match(html, /Prochain palier : dès 22 × Lot de 10 - [^<]*chacun\./);
});

test("comparateur : « Unitaire » est un prix unitaire ; un lot est nommé", () => {
  const { CompareColumn } = load("components/site/selection-views.tsx", {
    "next/link": "a",
    "@/components/site/media-image": { MediaImage: () => null },
    "@/components/site/list-buttons": { CompareButton: () => null, WishlistButton: () => null },
    "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, CART_ADDED_EVENT: "e", useCart: () => ({ add() {} }) },
    "@/components/site/api": { previewCart() {} },
    "@/components/site/use-families": {},
  });
  const column = (value) => flat(renderToStaticMarkup(React.createElement(CompareColumn, {
    slot: { id: "p", slug: "p" }, config: { key: "PI-1", qty: "1" }, quote: null, best: false, showDelay: false, showSummary: false, canCopy: false, specLabels: [],
    family: { slug: "p", name: "Potelet inventé", image_sha256: null, schema: [], opening_key: "PI-1", delivery_delay: null,
      items: [{ public_item_key: "PI-1", variant_axes: axes(value), axes: [], image_sha256: null, own_image_sha256: null, rows: ROWS }] },
    onConfig() {}, onCopy() {}, onRemove() {}, onRetry() {},
  })));
  assert.match(column("Unitaire"), />Prix unitaire</);
  assert.doesNotMatch(column("Unitaire"), /Prix du conditionnement|>Unitaire</);
  assert.match(column("Lot de 10"), />Prix du conditionnement<[\s\S]*>Lot de 10</);
});

test("« Ma sélection » et cartes : le prix « à partir de » d'un article « Unitaire » ne porte aucun conditionnement, au même montant", () => {
  const { familyPrice } = load("lib/site-catalog/listing-price.ts", {
    "./view": { priceRows: (_generation, item) => item.rows },
    "./variant-choice": { splitAccessories: (_schema, items) => ({ items }) },
    "@/components/product/minimum-quantity": { minimumQuantity: () => 1 },
  });
  const from = (value) => familyPrice({}, { axes: [], items: [{ variant_axes: axes(value), rows: [tier(1, null, "10.00")] }] }, "2026-12-18T00:00:00Z");
  assert.deepEqual(from("Unitaire"), { amount: "10.00", basis: "HT" });
  assert.deepEqual(from("Lot de 10"), { amount: "10.00", basis: "HT", pack: "Lot de 10" });
});

test("PDF : la fiche produit écrit « / unité » pour un article « Unitaire » (même aide)", () => {
  assert.match(read("lib/site-pdf/source.ts"), /pdfVariant\([^\n]*lotValue\(item\.variant_axes\)/);
});

test("reçu et devis : une ligne « Unitaire » garde l'en-tête « Prix unitaire » ; un lot non", () => {
  const { ReceiptDetails } = load("components/checkout/receipt-details.tsx", { "next/link": "a", "@/components/checkout/receipt-amounts": { ReceiptAmounts: () => null } });
  const receipt = (value) => ({ total_amount: "20.00", lines: [{ public_item_key: "PI-0000001", variant_axes: axes(value), quantity: 2, priced: true, unit_amount: "10.00", tax_basis_or_status: "HT", line_total: "20.00" }] });
  const head = (value) => flat(renderToStaticMarkup(React.createElement(ReceiptDetails, { receipt: receipt(value), isOrder: true })));
  assert.match(head("Unitaire"), />Prix unitaire</);
  assert.doesNotMatch(head("Lot de 10"), />Prix unitaire</);
});

test("studio du catalogue : « Unitaire » est un prix unitaire ; un lot est un prix du conditionnement", () => {
  const { StudioBody } = load("components/catalog/studio.tsx", {
    "next/link": "a", "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/components/site/media-image": { MediaImage: () => null },
    "@/components/site/list-buttons": { CompareButton: () => null, WishlistButton: () => null },
    "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, useCart: () => ({ add() {} }) },
    "@/components/cart/use-cart-preview": { quoteAllowed: () => true },
    "@/components/checkout/quote-draft": { startQuote: () => true },
    "@/components/site/api": { previewCart() {} },
    "@/components/site/use-families": { useFamilyItems: () => ({ status: "loading" }) },
  });
  const body = (value) => flat(renderToStaticMarkup(React.createElement(StudioBody, {
    family: { slug: "p", name: "Potelet inventé", image_sha256: null, schema: [], opening_key: "PI-1", delivery_delay: null,
      items: [{ public_item_key: "PI-1", variant_axes: axes(value), axes: [], image_sha256: null, own_image_sha256: null, rows: ROWS }] },
    target: { slug: "p", name: "Potelet inventé", category: null }, quoteClosed: false,
  })));
  assert.match(body("Unitaire"), />Prix unitaire</);
  assert.match(body("Lot de 10"), />Prix du conditionnement</);
});
