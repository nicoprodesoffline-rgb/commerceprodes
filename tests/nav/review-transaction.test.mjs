// Retours de relecture SOURCES et PARCOURS du 13/12 (P1, R, P2 ×2, P, Q, P3, rappel d'accessoires). Aucun serveur ; données inventées.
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
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        const found = [`${base}.ts`, `${base}.tsx`, base].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
        if (found && found.endsWith(".json")) return JSON.parse(fs.readFileSync(found, "utf8"));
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
  if (typeof node.type === "function") return text(node.type(node.props));
  return React.Children.toArray(node.props?.children).map(text).join("");
};
function hooks() {
  const values = [];
  let cursor = 0;
  const react = { ...React, useEffect() {}, useMemo: (f) => f(), useCallback: (f) => f, useRef: (current) => { const i = cursor++; if (!(i in values)) values[i] = { current }; return values[i]; }, useState(initial) {
    const i = cursor++;
    if (!(i in values)) values[i] = typeof initial === "function" ? initial() : initial;
    return [values[i], (next) => { values[i] = typeof next === "function" ? next(values[i]) : next; }];
  } };
  return { react, reset: () => { cursor = 0; } };
}
const dl = (key, quantity = 1) => ({ public_item_key: key, variant_axes: { coloris: "rouge" }, quantity, family_name: "Banc inventé", family_slug: "banc-invente", axes: [] });
const priced = (l, basis = "HT", unit = "100.00") => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: true, error_codes: [], superseded_by: {}, selection: { rate_id: "r1", unit_amount: unit, currency: "EUR", tax_basis_or_status: basis, valid_until_utc: null }, line_total: unit });
const refused = (l, codes, extra = {}) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: false, error_codes: codes, superseded_by: {}, selection: null, line_total: null, ...extra });

// ---- P1 et P2 (Entrée) : la quantité n'est enregistrée qu'à la sortie du champ ou sur Entrée, et seulement un entier valide ----
function stepper(quantity) {
  const h = hooks();
  const S = load("components/cart/cart-summary.tsx", { react: h.react, "next/link": "a" });
  const asked = [];
  const render = () => { h.reset(); return S.QuantityStepper({ id: "q0", quantity, name: "Banc inventé", detail: "Rouge", onQuantity: (q) => asked.push(q), onRemove() {} }); };
  const input = () => nodes(render(), (n) => n.type === "input")[0];
  return { render, input, asked };
}
test("P1 : sur une ligne à 10, « 1,5 », « 1500000 » et « 12,5 » ne changent rien ; la ligne garde 10 et le message reste après la sortie du champ", () => {
  for (const raw of ["1,5", "1500000", "12,5"]) {
    const s = stepper(10);
    for (let i = 1; i <= raw.length; i += 1) s.input().props.onChange({ target: { value: raw.slice(0, i) } });
    assert.deepEqual(s.asked, [], `${raw} : rien d'enregistré pendant la frappe`);
    s.input().props.onBlur();
    assert.deepEqual(s.asked, [], `${raw} : rien d'enregistré à la sortie`);
    assert.equal(s.input().props.value, "10", `${raw} : la dernière quantité valable revient`);
    assert.match(text(s.render()), /Saisissez une quantité entière entre 1 et 1 000 000\./, `${raw} : le message reste`);
  }
});
test("P1 : « 12 » s'enregistre une seule fois, à la sortie du champ ; P2 : Entrée enregistre sans envoyer le formulaire", () => {
  let s = stepper(10);
  s.input().props.onChange({ target: { value: "1" } });
  s.input().props.onChange({ target: { value: "12" } });
  assert.deepEqual(s.asked, []);
  s.input().props.onBlur();
  assert.deepEqual(s.asked, [12]);
  s = stepper(10);
  s.input().props.onChange({ target: { value: "7" } });
  const e = { key: "Enter", prevented: false, preventDefault() { this.prevented = true; } };
  s.input().props.onKeyDown(e);
  assert.equal(e.prevented, true, "Entrée n'envoie jamais le formulaire");
  assert.deepEqual(s.asked, [7]);
});

// ---- P2 (décision EC) : sous le minimum, ni devis ni commande ; une vraie absence de prix laisse le devis ----
test("P2 : une ligne sous le minimum bloque le devis ; une absence de prix sans minimum en cause le laisse", () => {
  const P = load("components/cart/use-cart-preview.ts", { "@/components/cart/cart-provider": { useCart() {} }, "@/components/site/api": { previewCart() {} } });
  const a = dl("PI-00000000A", 3);
  assert.equal(P.quoteAllowed({ lines: [refused(a, ["PRICE_WINDOW_UNAVAILABLE"], { minimum_quantity: 5 })] }), false, "3 < minimum 5");
  assert.equal(P.quoteAllowed({ lines: [refused(a, ["PRICE_WINDOW_UNAVAILABLE"])] }), true, "aucun prix maintenant, pas de minimum en cause");
  assert.equal(P.quoteAllowed({ lines: [refused(a, ["PRICE_WINDOW_UNAVAILABLE"], { minimum_quantity: 2 })] }), true, "au-dessus du minimum : vraie absence de prix");
  assert.equal(P.quoteAllowed({ lines: [refused(a, ["QUOTE_ONLY"])] }), true);
});

// ---- R, P3 : confirmation de commande ----
const SHOP = { ready: true, sequence: 3, tax_rate: "20.00", privacy: { version: "p1", text: "Avis inventé." }, cgv_version: "c1", delivery: { label: "Livraison sur rendez-vous", amount_ht: "45.00" }, payment: { cheque: { label: "Chèque", instructions: "x" }, virement: { label: "Virement", instructions: "x" }, mandat_administratif: { label: "Mandat", instructions: "x" } } };
function order(state) {
  const h = hooks();
  const real = load("components/cart/use-cart-preview.ts", { "@/components/cart/cart-provider": { useCart() {} }, "@/components/site/api": { previewCart() {} } });
  const lines = [dl("PI-00000000A")];
  const box = { state };
  const mod = load("components/checkout/checkout-flow.tsx", {
    react: h.react,
    "next/link": "a",
    "@/components/cart/cart-provider": { useCart: () => ({ ready: true, lines, ackSequence: 9, acknowledge() {}, clear() {} }) },
    "@/components/checkout/quote-draft": { useQuoteDraft: () => ({ draft: { ack_sequence: null, lines: [], refs: [] }, acknowledge() {}, setQuantity() {}, removeLine() {}, clear() {}, copyCart() {} }) },
    "@/components/cart/use-cart-preview": { quoteAllowed: real.quoteAllowed, usePreview: () => ({ state: box.state, lines, stale: false, refresh() {} }) },
    "@/components/cart/cart-summary": { CartLines: () => null, PreviewProblem: () => null, StaleBanner: () => null },
    "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind: "ready", commerce: SHOP }, needsReconfirm: false, refresh() {} }) },
    "@/components/checkout/account-book-prefill": { BookPicker: () => null, useAccountBook: () => null },
    "@/components/site/use-opening-metrics": { useOpeningMetrics() {} },
    "@/components/checkout/result-panel": { ResultPanel: () => null },
    "@/components/checkout/submit": { RECONFIRM: new Set(), Submitter: class { send() { return assert.fail("pas d'envoi"); } } },
  });
  const render = () => { h.reset(); return mod.CheckoutFlow({ mode: "order" }); };
  return { render, box };
}
const pv = (pls) => ({ persistence: "NONE", catalogue_sequence: 9, instant_utc: "x", accepted: pls.every((p) => p.accepted), outcome: "x", error_codes: [], lines: pls, currency: "EUR", total_amount: pls.every((p) => p.accepted) ? "100.00" : null });

// Mis à jour pour Q18-040 (décision Owner) : la seconde case et son « montant confirmé » sont retirés. La garde d'argent reste, sur le récapitulatif
// de la page : base non précisée + livraison sur rendez-vous → les lignes avec leur base, la livraison HT, jamais un TTC.
test("R : base non précisée + livraison sur rendez-vous payante → le récapitulatif garde chaque montant avec sa base, jamais un TTC", () => {
  const o = order({ kind: "ready", preview: pv([priced(dl("PI-00000000A"), "UNQUALIFIED")]) });
  let tree = o.render();
  const appointment = nodes(tree, (n) => n.type === "input" && n.props.name === "delivery_option" && n.props.value === "rendez_vous")[0];
  appointment.props.onChange();
  tree = o.render();
  assert.equal(byTestId(tree, "confirm-total").length, 0, "plus de montant à confirmer par une case");
  const recap = text(nodes(tree, (n) => typeof n.props?.className === "string" && /\bcheckout-summary\b/.test(n.props.className))[0]);
  assert.match(recap, /100,00\s€ \(base non précisée\)/);
  assert.match(recap, /45,00\s€ HT/, `livraison dite avec sa base : « ${recap} »`);
  assert.doesNotMatch(recap, /TTC/);
});

test("P3 : en panne après un premier aperçu, pas de « Vérification des prix… » sous le bandeau d'erreur", () => {
  const o = order({ kind: "ready", preview: pv([priced(dl("PI-00000000A"))]) });
  o.render();
  o.box.state = { kind: "network" };
  const tree = o.render();
  assert.equal(nodes(tree, (n) => n.type === "form").length, 1, "formulaire conservé");
  assert.doesNotMatch(text(tree), /Vérification des prix/);
  assert.equal(byTestId(tree, "submit")[0].props.disabled, true);
});

// ---- P : le reçu suit la même règle que le panier ----
test("P : reçu d'une commande dont une ligne n'est pas déclarée HT → ni TVA ni TTC, la base est dite", () => {
  const h = hooks();
  const { ResultPanel } = load("components/checkout/result-panel.tsx", { react: h.react, "next/link": "a" });
  const outcome = (basis) => ({ kind: "received", durable: true, ref: "CR-x", token: null, replay: false, objectKind: "order", number: "C-1", delivery: { option: "rendez_vous", label: "Livraison sur rendez-vous", amount_ht: "45.00", amount_tva: "9.00" }, payment: null,
    amounts: { total_ht: "145.00", total_tva: "29.00", total_ttc: "174.00", tax_rate: "20.00", excludes_quote_lines: false },
    receipt: { total_amount: "100.00", lines: [{ public_item_key: "PI-00000000A", variant_axes: {}, quantity: 1, priced: true, unit_amount: "100.00", tax_basis_or_status: basis, line_total: "100.00" }] } });
  globalThis.window ??= { location: { origin: "http://x" } };
  h.reset();
  const unq = text(ResultPanel({ outcome: outcome("UNQUALIFIED") }));
  assert.doesNotMatch(unq, /TVA \d|· TVA|comprises \d|174,00|29,00/, "aucun montant de TVA ni de TTC");
  assert.match(unq, /Total des articles 100,00\s€ \(base non précisée\)/);
  assert.match(unq, /ne sont pas affichés ici/);
  h.reset();
  const ht = text(ResultPanel({ outcome: outcome("HT") }));
  assert.match(ht, /Total TTC 174,00/);
});

// ---- Q : nom du contact borné à 120 (checkContact), erreur avant l'envoi, sans couper la saisie ----
test("Q : nom du contact au-delà de 120 caractères (seul ou « Prénom Nom ») → erreur près du champ, texte non coupé", () => {
  const C = load("components/checkout/contact-fields.tsx", {});
  const base = { ...C.EMPTY_CONTACT, organisation_name: "O", email: "a@example.invalid" };
  assert.match(C.validateContact({ ...base, contact_name: "x".repeat(121) }, null).contact_name ?? "", /120/);
  assert.equal(C.validateContact({ ...base, contact_name: "x".repeat(120) }, null).contact_name, undefined);
  let c = C.withNamePart(base, "first_name", "p".repeat(60));
  c = C.withNamePart(c, "last_name", "n".repeat(60));
  assert.equal(c.contact_name.length, 121, "rien n'est coupé");
  assert.match(C.validateContact(c, null).contact_name ?? "", /120/);
  const h = hooks();
  const F = load("components/checkout/contact-fields.tsx", { react: h.react });
  for (const split of [false, true]) {
    const tree = F.ContactFields({ value: c, onChange() {}, errors: {}, showErrors: false, splitName: split });
    const input = nodes(tree, (n) => n.type === "input" && n.props.id === "f-contact_name")[0];
    assert.equal(input.props.maxLength, undefined, "le champ ne coupe pas la saisie");
  }
});

// ---- Rappel d'accessoires : « Sur devis » seulement pour QUOTE_ONLY ----
test("rappel d'accessoires : sans prix publié → « Prix non disponible » ; « Sur devis » seulement si l'accessoire est QUOTE_ONLY", () => {
  const h = hooks();
  const mod = load("components/cart/cart-drawer.tsx", {
    react: h.react, "next/link": "a", "next/navigation": { usePathname: () => "/" },
    "@/components/cart/cart-provider": { CART_ADDED_EVENT: "x", CartCount: () => null, MAX_QUANTITY: 1000000, useCart: () => ({ add() {}, ackSequence: 9 }) },
    "@/components/cart/use-cart-preview": { quoteAllowed: () => false, useCartPreview: () => ({ state: { kind: "loading" }, lines: [], stale: false, refresh() {} }) },
    "@/components/cart/use-line-images": { useLineImages: () => ({}) },
    "@/components/site/media-image": { MediaImage: () => null },
  });
  const sug = (extra) => ({ name: "Housse", image_sha256: null, price: null, draft: dl("PI-00000000C", 5), ...extra });
  h.reset();
  const tree = mod.RecallBody({ recall: { added: { text: "Banc", amount: null, image_sha256: null }, suggestions: [sug({}), sug({ quoteOnly: true, draft: dl("PI-00000000D", 1) })] }, onClose() {} });
  const rows = byTestId(tree, "recall-suggestion").map(text);
  assert.match(rows[0], /Prix non disponible/);
  assert.doesNotMatch(rows[0], /Sur devis/);
  assert.match(rows[1], /Sur devis/);
});
