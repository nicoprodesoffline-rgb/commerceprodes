// Panier (03 UX-C15, V5 pasAPas) : quantité entière de 1 à 1 000 000, champ vide toléré pendant la saisie, dernière quantité valable rendue en quittant le
// champ, « − » à 1 retire la ligne, « + » au maximum n'écrête rien en silence ; prix de ligne : attente, panne, sur devis, prix non disponible et refus distincts.
// Aucun serveur ; données inventées.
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
function nodes(tree, predicate, expand = false) {
  const found = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (expand && typeof node.type === "function") return visit(node.type(node.props));
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
}
const text = (node) => {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return React.Children.toArray(node.props?.children).map(text).join("");
};

function hooks() {
  const values = [];
  let cursor = 0;
  const react = { ...React, useEffect() {}, useState(initial) {
    const i = cursor++;
    if (!(i in values)) values[i] = typeof initial === "function" ? initial() : initial;
    return [values[i], (next) => { values[i] = typeof next === "function" ? next(values[i]) : next; }];
  } };
  return { react, reset: () => { cursor = 0; } };
}

const h = hooks();
const S = load("components/cart/cart-summary.tsx", { react: h.react, "next/link": "a" });

test("quantité saisie : entier de 1 à 1 000 000, jamais arrondi ni écrêté", () => {
  for (const [raw, n] of [["1", 1], [" 12 ", 12], ["1000000", 1000000]]) assert.equal(S.parseQuantity(raw), n, raw);
  for (const raw of ["", "0", "-1", "1.5", "1,5", "2e3", "1000001", "abc", "9999999999999"]) assert.equal(S.parseQuantity(raw), null, raw);
});

function stepper(quantity) {
  const asked = [];
  let removed = 0;
  const render = () => { h.reset(); return S.QuantityStepper({ id: "q0", quantity, name: "Banc inventé", detail: "Rouge", onQuantity: (q) => asked.push(q), onRemove: () => { removed += 1; } }); };
  const input = (t) => nodes(t, (n) => n.type === "input")[0];
  const btn = (t, id) => nodes(t, (n) => n.props?.["data-testid"] === id)[0];
  return { render, input, btn, asked, removed: () => removed };
}

test("champ vide toléré pendant la saisie, aucune mutation ; saisie invalide signalée ; en quittant le champ la dernière quantité valable revient", () => {
  const s = stepper(4);
  let t = s.render();
  s.input(t).props.onChange({ target: { value: "" } });
  t = s.render();
  assert.equal(s.input(t).props.value, "");
  assert.equal(s.input(t).props["aria-invalid"], undefined, "vide = saisie en cours, pas une erreur");
  assert.deepEqual(s.asked, []);
  s.input(t).props.onChange({ target: { value: "2,5" } });
  t = s.render();
  assert.equal(s.input(t).props["aria-invalid"], true);
  assert.match(text(t), /Saisissez une quantité entière entre 1 et 1 000 000\./);
  assert.deepEqual(s.asked, []);
  s.input(t).props.onBlur();
  t = s.render();
  assert.equal(s.input(t).props.value, "4", "la dernière quantité valable revient");
  s.input(t).props.onChange({ target: { value: "7" } });
  assert.deepEqual(s.asked, [], "rien pendant la frappe (relecture PARCOURS P1)");
  s.input(s.render()).props.onBlur();
  assert.deepEqual(s.asked, [7], "enregistré à la sortie du champ");
});

test("« − » à 1 retire la ligne (V5) ; « − » au-delà diminue d'une unité de vente", () => {
  let s = stepper(1);
  s.btn(s.render(), "qty-minus").props.onClick();
  assert.equal(s.removed(), 1);
  assert.deepEqual(s.asked, []);
  s = stepper(3);
  s.btn(s.render(), "qty-minus").props.onClick();
  assert.deepEqual(s.asked, [2]);
});

test("« + » au maximum : rien n'est écrêté en silence, le maximum est dit", () => {
  const s = stepper(1000000);
  let t = s.render();
  s.btn(t, "qty-plus").props.onClick();
  t = s.render();
  assert.deepEqual(s.asked, []);
  assert.match(text(t), /Quantité maximale : 1 000 000\./);
  const s2 = stepper(5);
  s2.btn(s2.render(), "qty-plus").props.onClick();
  assert.deepEqual(s2.asked, [6]);
});

const line = (key, coloris, quantity = 1) => ({ public_item_key: key, variant_axes: { coloris }, quantity, family_name: "Banc inventé", family_slug: "banc-invente", axes: [{ label: "Coloris", value: coloris }] });
const L = [line("PI-00000000A", "rouge"), line("PI-00000000B", "vert"), line("PI-00000000C", "noir")];
const refused = (l, codes) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: false, error_codes: codes, superseded_by: {}, selection: null, line_total: null });

test("tableau du panier : sur devis, prix non disponible et refus sont distincts ; en panne, « non vérifiable », jamais une attente ni « sur devis »", () => {
  h.reset();
  const ready = S.CartLines({ lines: L, preview: { catalogue_sequence: 1, accepted: false, lines: [refused(L[0], ["QUOTE_ONLY"]), refused(L[1], ["PRICE_WINDOW_UNAVAILABLE"]), refused(L[2], ["ITEM_RETIRED"])], total_amount: null }, loading: false, editable: false });
  const rows = nodes(ready, (n) => n.props?.["data-testid"] === "cart-line").map((r) => text(r));
  assert.match(rows[0], /sur devis/);
  assert.match(rows[1], /prix non disponible/);
  assert.doesNotMatch(rows[1], /sur devis/);
  assert.doesNotMatch(rows[2], /sur devis|prix non disponible/);
  h.reset();
  const outage = S.CartLines({ lines: L, preview: null, loading: false, editable: false });
  const out = nodes(outage, (n) => n.props?.["data-testid"] === "cart-line").map((r) => text(r));
  for (const r of out) { assert.match(r, /non vérifiable/); assert.doesNotMatch(r, /devis|…/); }
  assert.match(text(nodes(outage, (n) => n.props?.["data-testid"] === "cart-total")[0]), /non vérifiable/);
});
