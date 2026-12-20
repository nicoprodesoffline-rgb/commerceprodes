// Q18-053, tranché par l'Owner (#130) : « Prochain palier : dès 22 unités - 29,00 € HT chacun » — un « - » entre la quantité et le prix, l'unité toujours nommée.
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
const axes = (value) => ({ conditionnement: value });
const tier = (min, max, amount) => ({ tier_quantity: min, quantity_min: min, quantity_max: max, validity_label: null, selected: true, error_codes: [], rate_id: `r${min}`, unit_amount: amount, currency: "EUR", tax_basis_or_status: "HT" });
const ROWS = [tier(1, 21, "10.00"), tier(22, null, "9.00")];
const flat = (html) => html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'").replace(/\s/g, " ");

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

const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const cells = (html) => [...html.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1]).trim());

test("unité : « dès 22 unités - 9,00 € HT chacun », et chaque palier du tableau nomme ses unités", () => {
  const html = fiche("Unitaire");
  assert.match(text(html), /Prochain palier : dès 22 unités - 9,00 € HT chacun\./);
  assert.deepEqual(cells(html).filter((c) => /^\d/.test(c) && !c.includes("€")), ["1 à 21 unités Quantité choisie", "22 unités et plus"]);
});

test("lot : « dès 22 × Lot de 10 - 9,00 € HT chacun », et le tableau nomme le lot", () => {
  const html = fiche("Lot de 10");
  assert.match(text(html), /Prochain palier : dès 22 × Lot de 10 - 9,00 € HT chacun\./);
  assert.deepEqual(cells(html).filter((c) => /^\d/.test(c) && !c.includes("€")), ["1 à 21 × Lot de 10 Quantité choisie", "22 × Lot de 10 et plus"]);
});

test("les quantités d'un palier : singulier, valeur seule, plage et « et plus »", () => {
  const { tierQuantity } = load("lib/site-catalog/tier-text.ts");
  assert.equal(tierQuantity(1, 1, null), "1 unité");
  assert.equal(tierQuantity(1, null, null), "1 unité et plus");
  assert.equal(tierQuantity(5, 5, null), "5 unités");
  assert.equal(tierQuantity(2, 4, null), "2 à 4 unités");
  assert.equal(tierQuantity(3, 3, "Lot de 10"), "3 × Lot de 10");
  assert.equal(tierQuantity(3, 5, "Lot de 10"), "3 à 5 × Lot de 10");
});

test("milliers à la française : « 1 000 unités », sur chaque forme ; le conditionnement publié reste tel quel", () => {
  const { tierQuantity, nextTierFrom } = load("lib/site-catalog/tier-text.ts");
  const n = (value) => new Intl.NumberFormat("fr-FR").format(value);
  assert.equal(tierQuantity(1000, 1000, null), `${n(1000)} unités`);
  assert.equal(tierQuantity(1000, 24999, null), `${n(1000)} à ${n(24999)} unités`);
  assert.equal(tierQuantity(12000, null, "Lot de 1000"), `${n(12000)} × Lot de 1000 et plus`);
  assert.equal(nextTierFrom(1000, null).replace(/\s/g, " "), "dès 1 000 unités");
});

test("PDF : le séparateur de milliers reste lisible (jamais « ? »)", () => {
  const { pdfVariant, printableText } = load("lib/site-pdf/model.ts");
  const rows = pdfVariant({ public_item_key: "PI-0000001", axes: [], rows: [tier(1000, null, "9.00")] }, null).rows;
  assert.equal(printableText(rows[0].quantity), "1 000 unités et plus");
});

test("comparateur et studio : la même écriture dans leurs listes de paliers", () => {
  for (const file of ["components/site/selection-views.tsx", "components/catalog/studio.tsx"]) {
    assert.match(read(file), /tierQuantity\(r\.quantity_min, r\.quantity_max, pack\)/, file);
    assert.doesNotMatch(read(file), /quantityRange/, file);
  }
});

test("PDF : la colonne « Quantité » nomme l'unité ou le lot", () => {
  const { pdfVariant } = load("lib/site-pdf/model.ts");
  const view = { public_item_key: "PI-0000001", axes: [], rows: ROWS };
  assert.deepEqual(pdfVariant(view, null).rows.map((r) => r.quantity), ["1 à 21 unités", "22 unités et plus"]);
  assert.deepEqual(pdfVariant(view, "Lot de 10").rows.map((r) => r.quantity), ["1 à 21 × Lot de 10", "22 × Lot de 10 et plus"]);
});
