// Panier (demande EC, lot Q18-035/040) : un article « Unitaire » (valeur publiée par la Factory) ou « à l'unité » est vendu à l'unité :
// le prix se dit « / unité », jamais « / conditionnement ». Un vrai lot garde « / conditionnement ». Valeurs inventées.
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


const line = (key, cond) => ({ public_item_key: key, variant_axes: { conditionnement: cond }, quantity: 2, family_name: "Banc inventé", family_slug: "banc-invente", axes: [{ label: "Conditionnement", value: cond }] });
const priced = (l) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: true, error_codes: [], superseded_by: {}, selection: { rate_id: "r1", unit_amount: "10.00", currency: "EUR", tax_basis_or_status: "HT", valid_until_utc: null }, line_total: "20.00" });

test("panier : « Unitaire » et « à l'unité » → prix « / unité » ; « Lot de 10 » → « / conditionnement »", () => {
  const S = load("components/cart/cart-summary.tsx", { react: { ...React, useEffect() {}, useMemo: (f) => f() }, "next/link": "a" });
  const L = [line("PI-00000000A", "Unitaire"), line("PI-00000000B", "à l'unité"), line("PI-00000000C", "Lot de 10")];
  const tree = S.CartLines({ lines: L, preview: { catalogue_sequence: 1, accepted: true, lines: L.map(priced), total_amount: "60.00" }, loading: false, editable: false });
  const out = byTestId(tree, "cart-line").map(text);
  assert.match(out[0], /\/ unité/);
  assert.doesNotMatch(out[0], /\/ conditionnement/);
  assert.match(out[1], /\/ unité/);
  assert.match(out[2], /\/ conditionnement/);
});
