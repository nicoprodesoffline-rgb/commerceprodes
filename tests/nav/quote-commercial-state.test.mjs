// Lot E1 (V5.2), P2 de PARCOURS (team/PARCOURS/RELECTURE_V5.md) : sur /devis, une ligne dont l'article est « Prix sur demande » ou « Temporairement indisponible »
// porte le même libellé qu'au panier et au tiroir (COMMERCIAL_STATE_LABEL), jamais le « prix non disponible » générique ; le devis reste possible.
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
const expand = (tree, pred) => {
  const found = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node.type === "function" && !node.type.stub) return visit(node.type(node.props));
    if (pred(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
};
function hooks() {
  const values = [];
  const effects = [];
  let cursor = 0;
  const react = { ...React, useEffect: (f) => effects.push(f), useMemo: (f) => f(), useCallback: (f) => f, useRef: (current) => { const i = cursor++; if (!(i in values)) values[i] = { current }; return values[i]; }, useState(initial) {
    const i = cursor++;
    if (!(i in values)) values[i] = typeof initial === "function" ? initial() : initial;
    return [values[i], (next) => { values[i] = typeof next === "function" ? next(values[i]) : next; }];
  } };
  return { react, effects, reset: () => { cursor = 0; effects.length = 0; } };
}
const stub = (f) => Object.assign(f, { stub: true });

const line = (key, coloris, quantity = 1) => ({ public_item_key: key, variant_axes: { coloris }, quantity, family_name: `Banc ${coloris}`, family_slug: "banc-invente", axes: [{ label: "Coloris", value: coloris }] });
const CART = [line("PI-00000000A", "rouge", 2)];
const DRAFT = [line("PI-00000000B", "vert", 5)];
const pl = (l, codes = []) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: codes.length === 0, error_codes: codes, superseded_by: {}, selection: codes.length ? null : { rate_id: "r1", unit_amount: "2.00", currency: "EUR", tax_basis_or_status: "HT", valid_until_utc: null }, line_total: codes.length ? null : "10.00" });
const SHOP = { ready: true, sequence: 3, tax_rate: "20.00", privacy: { version: "p1", text: "Avis inventé." }, cgv_version: "c1", delivery: { label: "Rendez-vous", amount_ht: "1.00" }, payment: {} };
const RECEIVED = { kind: "received", durable: true, ref: "QR-x", token: null, replay: false, receipt: null, objectKind: "quote_request", number: null, amounts: null, delivery: null, payment: null };

function flow({ draftLines, refs = [], cartLines = CART, outcome = RECEIVED, previewKind = "ready", codes = [], minimum, state }) {
  const h = hooks();
  const calls = { cartClear: 0, quoteClear: 0, sent: [], previewLines: null, copied: [], panel: null, removed: [], refsAdded: [] };
  const draft = { lines: draftLines, refs };
  const box = { previewKind };
  const real = load("components/cart/use-cart-preview.ts", { "@/components/cart/cart-provider": { useCart() {} }, "@/components/site/api": { previewCart() {} } });
  const mod = load("components/checkout/quote-flow.tsx", {
    react: h.react,
    "next/link": "a",
    "@/components/cart/cart-provider": { useCart: () => ({ ready: true, lines: cartLines, ackSequence: 9, acknowledge() {}, clear: () => { calls.cartClear += 1; } }) },
    "@/components/checkout/quote-draft": { useQuoteDraft: () => ({ draft: { ack_sequence: 9, lines: draft.lines, refs: draft.refs }, acknowledge() {}, setQuantity() {},
      removeLine: (i) => { calls.removed.push(i); draft.lines = draft.lines.filter((_, j) => j !== i); box.previewKind = "loading"; },
      clear: () => { calls.quoteClear += 1; draft.lines = []; draft.refs = []; }, copyCart: (l, a) => { calls.copied.push([l, a]); return { added: l.length, skipped: 0 }; },
      addRef: (r) => { calls.refsAdded.push(r); draft.refs = [...draft.refs, r]; return "added"; }, removeRef() {} }) },
    "@/components/cart/use-cart-preview": {
      quoteAllowed: real.quoteAllowed, belowMinimum: real.belowMinimum,
      usePreview: (lines) => { calls.previewLines = lines; return { state: !lines.length ? { kind: "empty" } : box.previewKind === "ready" ? { kind: "ready", preview: { persistence: "NONE", catalogue_sequence: 9, instant_utc: "x", accepted: codes.length === 0, outcome: "x", error_codes: [], lines: lines.map((l) => ({ ...pl(l, codes), ...(minimum ? { minimum_quantity: minimum } : {}), ...(state ? { commercial_state: state } : {}) })), currency: "EUR", total_amount: codes.length ? null : "10.00" } } : { kind: box.previewKind }, lines, stale: false, refresh() {} }; },
    },
    "@/components/cart/cart-summary": { PreviewProblem: stub(() => null), StaleBanner: stub(() => null) },
    "@/components/cart/tax-totals": { TaxTotals: stub(() => null), taxAmounts: () => ({ amounts: { total_ttc: "12.00" } }) },
    "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind: "ready", commerce: SHOP }, needsReconfirm: false, refresh() {} }) },
    "@/components/checkout/contact-fields": { EMPTY_CONTACT: {}, ContactFields: stub(function ContactFields() { return null; }), ErrorSummary: stub(() => null), validateContact: () => ({}), contactBody: () => ({ organisation_name: "Mairie inventée" }) },
    "@/components/checkout/account-book-prefill": { useAccountBook: () => null },
    "@/components/site/use-opening-metrics": { useOpeningMetrics() {} },
    "@/components/checkout/result-panel": { ResultPanel: stub((props) => { calls.panel = props; return null; }) },
    "@/components/checkout/submit": { RECONFIRM: new Set(["PRICE_CHANGED"]), Submitter: class { send(p, r, e) { calls.sent.push({ path: p, request: r, extras: e }); return Promise.resolve(outcome); } } },
  });
  const render = () => { h.reset(); return mod.QuoteFlow({}); };
  return { render, calls, box, draft, effects: h.effects };
}
const form = (t) => nodes(t, (n) => n.type === "form")[0];
const submitBtn = (t) => expand(t, (n) => n.props?.["data-testid"] === "submit")[0];

const lineOf = (t) => expand(t, (n) => n.props?.["data-testid"] === "cart-line")[0];

test("devis : « Temporairement indisponible » et « Prix sur demande » gardent sur /devis le libellé du panier, et le message de l'état ; envoi possible", () => {
  for (const [state, label, message] of [
    ["unavailable", "Temporairement indisponible", "Temporairement indisponible : commande impossible, devis possible."],
    ["on_request", "Prix sur demande", "Prix sur demande : demandez un devis pour cet article."],
  ]) {
    const t = flow({ draftLines: DRAFT, codes: ["PRICE_WINDOW_UNAVAILABLE"], state }).render();
    const l = lineOf(t);
    assert.equal(l.props["data-state"], "commercial", state);
    const shown = text(l);
    assert.match(shown, new RegExp(label), `${state} : libellé`);
    assert.doesNotMatch(shown, /prix non disponible/i, `${state} : jamais le libellé générique`);
    assert.match(shown, new RegExp(message.replace(/[.()]/g, "\\$&")), `${state} : message`);
    assert.equal(submitBtn(t).props.disabled, false, `${state} : le devis reste possible`);
  }
});

test("devis : sans état, une ligne sans fenêtre dit toujours « prix non disponible » (rien ne change)", () => {
  const l = lineOf(flow({ draftLines: DRAFT, codes: ["PRICE_WINDOW_UNAVAILABLE"] }).render());
  assert.equal(l.props["data-state"], "unpriced");
  assert.match(text(l), /prix non disponible/);
});
