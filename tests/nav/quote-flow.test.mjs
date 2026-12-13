// Parcours devis sur le BROUILLON (03 UX-C15/C16, audit B17) : le panier copie ses lignes dans le brouillon puis ouvre /devis ; la demande envoie les lignes
// du brouillon, jamais celles du panier ; le brouillon n'est vidé qu'après un reçu durable ; le panier n'est jamais vidé par un devis ; sans ligne exacte,
// l'envoi en ligne est BLOQUÉ (aucun POST, aucun faux succès). Aucun serveur ; données inventées.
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

const line = (key, coloris, quantity = 1) => ({ public_item_key: key, variant_axes: { coloris }, quantity, family_name: "Banc inventé", family_slug: "banc-invente", axes: [{ label: "Coloris", value: coloris }] });
const CART = [line("PI-00000000A", "rouge", 2)];
const DRAFT = [line("PI-00000000B", "vert", 5)];
const pl = (l) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: true, error_codes: [], superseded_by: {}, selection: { rate_id: "r1", unit_amount: "2.00", currency: "EUR", tax_basis_or_status: "HT", valid_until_utc: null }, line_total: "10.00" });
const SHOP = { ready: true, sequence: 3, privacy: { version: "p1", text: "Avis inventé." }, cgv_version: "c1", delivery: { label: "Rendez-vous", amount_ht: "1.00" }, payment: {} };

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

function flow({ draftLines, cartLines = CART, outcome = { kind: "received", durable: true, ref: "QR-x", token: null, replay: false, receipt: null, objectKind: "quote_request", number: null, amounts: null, delivery: null, payment: null } }) {
  const h = hooks();
  const calls = { cartClear: 0, quoteClear: 0, sent: [], previewLines: null, copied: [], panel: null };
  const draft = { lines: draftLines };
  const mod = load("components/checkout/checkout-flow.tsx", {
    react: h.react,
    "next/link": "a",
    "@/components/cart/cart-provider": { useCart: () => ({ ready: true, lines: cartLines, ackSequence: 9, acknowledge() {}, clear: () => { calls.cartClear += 1; } }) },
    "@/components/checkout/quote-draft": { useQuoteDraft: () => ({ draft: { ack_sequence: 9, lines: draft.lines, refs: [] }, acknowledge() {}, setQuantity() {}, removeLine() {}, clear: () => { calls.quoteClear += 1; draft.lines = []; }, copyCart: (l, a) => { calls.copied.push([l, a]); return { added: l.length, skipped: 0 }; } }) },
    "@/components/cart/use-cart-preview": {
      quoteAllowed: () => true,
      usePreview: (lines) => { calls.previewLines = lines; return { state: lines.length ? { kind: "ready", preview: { persistence: "NONE", catalogue_sequence: 9, instant_utc: "x", accepted: true, outcome: "SELECTED", error_codes: [], lines: lines.map(pl), currency: "EUR", total_amount: "10.00" } } : { kind: "empty" }, lines, stale: false, refresh() {} }; },
    },
    "@/components/cart/cart-summary": { CartLines: () => null, PreviewProblem: () => null, StaleBanner: () => null },
    "@/components/cart/tax-totals": { TaxTotals: () => null, allPricedHt: () => true, taxAmounts: () => ({ amounts: { total_ttc: "12.00" } }) },
    "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind: "ready", commerce: SHOP }, needsReconfirm: false, refresh() {} }) },
    "@/components/checkout/contact-fields": { EMPTY_CONTACT: {}, ContactFields: () => null, ErrorSummary: () => null, validateContact: () => ({}), contactBody: () => ({ organisation_name: "Mairie inventée" }) },
    "@/components/checkout/account-book-prefill": { BookPicker: () => null, useAccountBook: () => null },
    "@/components/site/use-opening-metrics": { useOpeningMetrics() {} },
    "@/components/checkout/result-panel": { ResultPanel: (props) => { calls.panel = props; return null; } },
    "@/components/checkout/submit": { RECONFIRM: new Set(), Submitter: class { send(p, r, e) { calls.sent.push({ path: p, request: r, extras: e }); return Promise.resolve(outcome); } } },
  });
  const render = () => { h.reset(); return mod.CheckoutFlow({ mode: "quote" }); };
  return { render, calls };
}

test("devis : l'aperçu et l'envoi portent les lignes du BROUILLON ; reçu durable → brouillon vidé, panier jamais vidé", async () => {
  const f = flow({ draftLines: DRAFT });
  const tree = f.render();
  assert.equal(f.calls.previewLines, DRAFT, "aperçu des lignes du brouillon, pas du panier");
  const form = nodes(tree, (n) => n.type === "form")[0];
  await form.props.onSubmit({ preventDefault() {} });
  assert.equal(f.calls.sent.length, 1);
  assert.equal(f.calls.sent[0].path, "/api/site/quote");
  assert.deepEqual(f.calls.sent[0].request.lines.map((l) => [l.public_item_key, l.quantity]), [["PI-00000000B", 5]]);
  assert.equal(f.calls.sent[0].request.catalogue_sequence, 9);
  assert.equal(f.calls.quoteClear, 1, "brouillon consommé après reçu durable");
  assert.equal(f.calls.cartClear, 0, "un devis ne vide jamais le panier");
});

test("devis refusé ou réponse perdue : le brouillon reste", async () => {
  for (const outcome of [{ kind: "network" }, { kind: "refused", status: 422, codes: ["INVALID_DATA"], superseded: {}, rules: [] }, { kind: "accepted_not_durable", persistence: "NONE" }]) {
    const f = flow({ draftLines: DRAFT, outcome });
    const form = nodes(f.render(), (n) => n.type === "form")[0];
    await form.props.onSubmit({ preventDefault() {} });
    assert.equal(f.calls.quoteClear, 0, outcome.kind);
    assert.equal(f.calls.cartClear, 0, outcome.kind);
  }
});

test("brouillon sans ligne exacte : écran « Références » avec « Reprendre mon panier », envoi BLOQUÉ (aucun formulaire, aucun POST)", () => {
  const f = flow({ draftLines: [] });
  const tree = f.render();
  assert.equal(nodes(tree, (n) => n.type === "form").length, 0);
  const empty = nodes(tree, (n) => typeof n.type === "function" && n.type.name === "QuoteWithoutLines")[0];
  assert.ok(empty, "écran du brouillon vide");
  const inner = empty.type(empty.props);
  assert.equal(byTestId(inner, "quote-free-blocked").length, 1);
  const copy = nodes(inner, (n) => typeof n.type === "function" && n.type.name === "CopyCartButton")[0];
  assert.ok(copy, "« Reprendre mon panier » proposé quand le panier a des lignes");
  copy.props.onCopy();
  assert.deepEqual(f.calls.copied, [[CART, 9]], "copie explicite des lignes du panier");
  assert.equal(f.calls.sent.length, 0);
});

test("panier : « Demander un devis » copie les lignes du panier dans le brouillon avec la génération vue, sans toucher au panier", () => {
  const started = [];
  const cartCalls = [];
  const mod = load("components/cart/cart-view.tsx", {
    react: hooks().react,
    "next/link": "a",
    "@/components/cart/account-cart-notice": { AccountCartNotice: () => null },
    "@/components/cart/cart-provider": { useCart: () => ({ ready: true, ackSequence: 9, acknowledge: () => cartCalls.push("ack"), setQuantity: () => cartCalls.push("qty"), remove: () => cartCalls.push("remove"), accountSync: { status: "off" } }) },
    "@/lib/site-accounts/cart-sync": { cartScreen: () => "cart" },
    "@/components/cart/cart-summary": { CartLines: () => null, PreviewProblem: () => null, StaleBanner: () => null },
    "@/components/cart/tax-totals": { TaxTotals: () => null },
    "@/components/cart/use-cart-preview": { quoteAllowed: () => true, useCartPreview: () => ({ state: { kind: "ready", preview: { catalogue_sequence: 10, accepted: false, lines: CART.map(pl) } }, lines: CART, stale: false, refresh() {} }) },
    "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind: "loading" }, needsReconfirm: false }) },
    "@/components/checkout/quote-draft": { QUOTE_REFUSED: "refus", startQuote: (l, s) => { started.push([l, s]); return true; } },
  });
  const tree = mod.CartView();
  const go = byTestId(tree, "go-quote");
  assert.equal(go.length, 1);
  assert.equal(go[0].props.href, "/devis", "URL inchangée");
  go[0].props.onClick();
  assert.deepEqual(started, [[CART, 9]]);
  assert.deepEqual(cartCalls, [], "aucune mutation du panier");
});

test("après un devis reçu (brouillon vidé), « commander ce panier » n'est proposé que si le devis portait exactement les lignes du panier", async () => {
  for (const [draftLines, kept] of [[CART, true], [DRAFT, false]]) {
    const f = flow({ draftLines });
    const form = nodes(f.render(), (n) => n.type === "form")[0];
    await form.props.onSubmit({ preventDefault() {} });
    const panelNode = f.render();
    assert.equal(f.calls.quoteClear, 1);
    const panel = typeof panelNode?.type === "function" ? (panelNode.type(panelNode.props), f.calls.panel) : f.calls.panel;
    assert.equal(panel.cartKept, kept, kept ? "mêmes lignes que le panier" : "devis venu d'ailleurs : rien n'est affirmé sur le panier");
    if (kept) assert.equal(panel.cartOrderable, true, "commandable selon l'aperçu figé au moment de l'envoi, pas l'aperçu du brouillon vidé");
  }
});

test("BLOQUANT f0d97c4f : changer une quantité sur /devis garde le formulaire monté (focus, saisie de « 12 ») ; seule la zone de prix attend, l'envoi est suspendu", async () => {
  const h = hooks();
  const draft = { lines: [line("PI-00000000B", "vert", 5)] };
  let mode = "ready";
  const typed = [];
  const props = { lines: null };
  const mod = load("components/checkout/checkout-flow.tsx", {
    react: h.react,
    "next/link": "a",
    "@/components/cart/cart-provider": { useCart: () => ({ ready: true, lines: CART, ackSequence: 9, acknowledge() {}, clear() {} }) },
    "@/components/checkout/quote-draft": { useQuoteDraft: () => ({ draft: { ack_sequence: 9, lines: draft.lines, refs: [] }, acknowledge() {}, removeLine() {}, clear() {}, copyCart: () => ({ added: 0, skipped: 0 }),
      setQuantity: (i, q) => { typed.push(q); draft.lines = draft.lines.map((l, j) => (j === i ? { ...l, quantity: q } : l)); mode = "loading"; return true; } }) },
    "@/components/cart/use-cart-preview": {
      quoteAllowed: () => true,
      usePreview: (lines) => ({ state: mode === "loading" ? { kind: "loading" } : { kind: "ready", preview: { persistence: "NONE", catalogue_sequence: 9, instant_utc: "x", accepted: true, outcome: "SELECTED", error_codes: [], lines: lines.map(pl), currency: "EUR", total_amount: "10.00" } }, lines, stale: false, refresh() {} }),
    },
    "@/components/cart/cart-summary": { CartLines: function CartLines(p) { props.lines = p; return null; }, PreviewProblem: () => null, StaleBanner: () => null },
    "@/components/cart/tax-totals": { TaxTotals: () => null, allPricedHt: () => true, taxAmounts: () => ({ amounts: { total_ttc: "12.00" } }) },
    "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind: "ready", commerce: SHOP }, needsReconfirm: false, refresh() {} }) },
    "@/components/checkout/contact-fields": { EMPTY_CONTACT: {}, ContactFields: () => null, ErrorSummary: () => null, validateContact: () => ({}), contactBody: () => ({}) },
    "@/components/checkout/account-book-prefill": { BookPicker: () => null, useAccountBook: () => null },
    "@/components/site/use-opening-metrics": { useOpeningMetrics() {} },
    "@/components/checkout/result-panel": { ResultPanel: () => null },
    "@/components/checkout/submit": { RECONFIRM: new Set(), Submitter: class { send() { return assert.fail("aucun envoi pendant la vérification"); } } },
  });
  const render = () => { h.reset(); return mod.CheckoutFlow({ mode: "quote" }); };
  const cartLinesOf = (t) => nodes(t, (n) => typeof n.type === "function" && n.type.name === "CartLines")[0];
  let tree = render();
  let table = cartLinesOf(tree);
  assert.ok(table, "récapitulatif affiché");
  // Le champ quantité (dans CartLines) reçoit « 1 » puis « 2 » au clavier : entre les deux, l'aperçu est en cours.
  table.props.onQuantity(0, 1);
  tree = render();
  assert.equal(nodes(tree, (n) => n.type === "form").length, 1, "le formulaire reste en place pendant la vérification");
  table = cartLinesOf(tree);
  assert.ok(table, "le tableau des lignes, et donc le champ et son focus, restent montés");
  assert.equal(table.props.loading, true, "seule la zone de prix montre l'attente");
  assert.equal(table.props.preview, null, "aucun ancien prix montré comme confirmé");
  table.props.onQuantity(0, 12);
  assert.deepEqual(typed, [1, 12]);
  assert.equal(draft.lines[0].quantity, 12, "« 12 » saisi");
  tree = render();
  const submit = nodes(tree, (n) => n.props?.["data-testid"] === "submit")[0];
  assert.equal(submit.props.disabled, true, "envoi suspendu tant que l'aperçu n'est pas revenu");
  const form = nodes(tree, (n) => n.type === "form")[0];
  await form.props.onSubmit({ preventDefault() {} });
  mode = "ready";
  tree = render();
  assert.equal(nodes(tree, (n) => n.props?.["data-testid"] === "submit")[0].props.disabled, false, "aperçu revenu : envoi possible");
});
