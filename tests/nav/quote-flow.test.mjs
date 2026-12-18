// Devis express V5 (03 UX-C16, réserves 04) sur QuoteFlow : 01 besoin, 02 références, 03 coordonnées ; lignes = BROUILLON (jamais le panier) ; reçu durable → brouillon
// vidé, panier jamais vidé ; sans ligne exacte ou avec des exemples indicatifs, envoi BLOQUÉ (aucun POST, aucun faux succès). Aucun serveur ; données inventées.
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

function flow({ draftLines, refs = [], cartLines = CART, outcome = RECEIVED, previewKind = "ready", codes = [], minimum }) {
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
      usePreview: (lines) => { calls.previewLines = lines; return { state: !lines.length ? { kind: "empty" } : box.previewKind === "ready" ? { kind: "ready", preview: { persistence: "NONE", catalogue_sequence: 9, instant_utc: "x", accepted: codes.length === 0, outcome: "x", error_codes: [], lines: lines.map((l) => ({ ...pl(l, codes), ...(minimum ? { minimum_quantity: minimum } : {}) })), currency: "EUR", total_amount: codes.length ? null : "10.00" } } : { kind: box.previewKind }, lines, stale: false, refresh() {} }; },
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

test("ordre V5 : 01 Votre besoin (#f-message), 02 Références et exemples, 03 Vos coordonnées ; « Récapitulatif » au-dessus des lignes", () => {
  const t = flow({ draftLines: DRAFT }).render();
  const order = expand(t, (n) => n.type === "h2" || n.type === "h3" || n.type === "textarea" || (typeof n.type === "function" && n.type.name === "ContactFields")).map((n) => (n.type === "textarea" ? "#f-message" : typeof n.type === "function" ? "ContactFields" : text(n)));
  assert.deepEqual(order, ["Votre besoin", "#f-message", "Références et exemples Facultatif", "Récapitulatif", "Vos coordonnées", "ContactFields"]);
});

test("aperçu et envoi portent les lignes du BROUILLON ; reçu durable → brouillon vidé, panier jamais vidé", async () => {
  const f = flow({ draftLines: DRAFT });
  const t = f.render();
  assert.equal(f.calls.previewLines, DRAFT);
  assert.equal(submitBtn(t).props.disabled, false);
  await form(t).props.onSubmit({ preventDefault() {} });
  assert.equal(f.calls.sent.length, 1);
  assert.equal(f.calls.sent[0].path, "/api/site/quote");
  assert.deepEqual(f.calls.sent[0].request.lines.map((l) => [l.public_item_key, l.quantity]), [["PI-00000000B", 5]]);
  assert.equal(f.calls.sent[0].request.catalogue_sequence, 9);
  assert.equal(f.calls.quoteClear, 1);
  assert.equal(f.calls.cartClear, 0);
});

test("refus, réponse perdue ou non durable : le brouillon reste, le panier aussi", async () => {
  for (const outcome of [{ kind: "network" }, { kind: "refused", status: 422, codes: ["INVALID_DATA"], superseded: {}, rules: [] }, { kind: "accepted_not_durable", persistence: "NONE" }]) {
    const f = flow({ draftLines: DRAFT, outcome });
    await form(f.render()).props.onSubmit({ preventDefault() {} });
    assert.equal(f.calls.quoteClear, 0, outcome.kind);
    assert.equal(f.calls.cartClear, 0, outcome.kind);
  }
});

test("devis sans ligne exacte : le formulaire V5 reste affiché, l'envoi est BLOQUÉ (bouton désactivé, aucun POST), renvoi vers le contact ; « Reprendre » copie le panier", async () => {
  const f = flow({ draftLines: [] });
  const t = f.render();
  assert.ok(form(t), "formulaire présent");
  assert.equal(submitBtn(t).props.disabled, true);
  // Q18-031 : les deux textes rayés disparaissent de l'écran ; la raison du blocage reste annoncée aux lecteurs d'écran.
  assert.equal(expand(t, (n) => n.props?.["data-testid"] === "quote-free-blocked").length, 0);
  assert.doesNotMatch(text(t), /Sans article précis, écrivez-nous/);
  const status = expand(t, (n) => n.props?.["data-testid"] === "submit-status")[0];
  assert.equal(status.props.className, "sr-only");
  assert.match(text(status), /Envoi impossible sans article précis/);
  await form(t).props.onSubmit({ preventDefault() {} });
  assert.equal(f.calls.sent.length, 0);
  expand(t, (n) => n.props?.["data-testid"] === "quote-copy-cart")[0].props.onClick();
  assert.deepEqual(f.calls.copied, [[CART, 9]]);
});

test("exemples indicatifs avec des lignes : non transportables, l'envoi est BLOQUÉ et le dit (jamais perdus en silence)", async () => {
  const f = flow({ draftLines: DRAFT, refs: [{ family_slug: "abri-invente", family_name: "Abri inventé" }] });
  const t = f.render();
  assert.equal(submitBtn(t).props.disabled, true);
  assert.match(text(t), /exemples ajoutés à titre indicatif ne peuvent pas encore être transmis/);
  assert.equal(expand(t, (n) => n.props?.["data-testid"] === "submit-status")[0].props.className, undefined, "ce motif-là reste visible");
  assert.match(text(t), /Abri inventé.*Exemple à discuter/);
  await form(t).props.onSubmit({ preventDefault() {} });
  assert.equal(f.calls.sent.length, 0);
});

test("ligne « sur devis » : texte exact « sur devis » (cart-line), devis possible ; sans prix publié : « prix non disponible », devis possible ; sous le minimum : motif sur la ligne, envoi bloqué", () => {
  let t = flow({ draftLines: DRAFT, codes: ["QUOTE_ONLY"] }).render();
  const row = expand(t, (n) => n.props?.["data-testid"] === "cart-line")[0];
  assert.ok(expand(row, (n) => n.type === "span" && text(n) === "sur devis").length >= 1);
  assert.equal(submitBtn(t).props.disabled, false);
  t = flow({ draftLines: [line("PI-00000000B", "vert", 3)], codes: ["PRICE_WINDOW_UNAVAILABLE"] }).render();
  assert.match(text(t), /prix non disponible/);
  assert.doesNotMatch(text(expand(t, (n) => n.props?.["data-testid"] === "cart-line")[0]), /sur devis/);
  assert.equal(submitBtn(t).props.disabled, false, "vraie absence de prix : devis possible");
  t = flow({ draftLines: [line("PI-00000000B", "vert", 3)], codes: ["PRICE_WINDOW_UNAVAILABLE"], minimum: 5 }).render();
  assert.match(text(t), /minimum : 5 pièces/);
  assert.equal(submitBtn(t).props.disabled, true, "sous le minimum : envoi bloqué (décision EC)");
});

test("retirer une ligne pendant la vérification garde le formulaire monté ; envoi suspendu jusqu'au retour de l'aperçu", () => {
  const f = flow({ draftLines: [...DRAFT, line("PI-00000000C", "noir", 1)] });
  let t = f.render();
  const removeBtn = expand(t, (n) => n.type === "button" && /Retirer Banc noir/.test(n.props["aria-label"] ?? ""))[0];
  removeBtn.props.onClick();
  assert.deepEqual(f.calls.removed, [1]);
  t = f.render();
  assert.ok(form(t), "formulaire toujours monté");
  assert.equal(submitBtn(t).props.disabled, true);
  assert.match(text(t), /Vérification/);
  f.box.previewKind = "ready";
  t = f.render();
  assert.equal(submitBtn(t).props.disabled, false);
});

test("après un devis reçu, « commander ce panier » n'est proposé que si le devis portait exactement les lignes du panier", async () => {
  for (const [draftLines, kept] of [[CART, true], [DRAFT, false]]) {
    const f = flow({ draftLines });
    await form(f.render()).props.onSubmit({ preventDefault() {} });
    const node = f.render();
    node.type(node.props);
    assert.equal(f.calls.panel.cartKept, kept);
    if (kept) assert.equal(f.calls.panel.cartOrderable, true);
  }
});

test("recherche d'exemples : serveur existant (/api/site/search), cinq résultats au plus, déjà choisis exclus, sélection explicite", async () => {
  const f = flow({ draftLines: [], refs: [{ family_slug: "f1", family_name: "Famille 1" }] });
  const asked = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (url) => { asked.push(url); return { ok: true, json: async () => ({ results: Array.from({ length: 8 }, (_, i) => ({ slug: `f${i + 1}`, name: `Famille ${i + 1}` })) }) }; };
  try {
    let t = f.render();
    expand(t, (n) => n.type === "input" && n.props.id === "quote-search")[0].props.onChange({ target: { value: "fa" } });
    t = f.render();
    expand(t, () => false); // rend les sous-composants : leurs effets s'inscrivent
    for (const e of f.effects.splice(0)) e();
    await new Promise((r) => setTimeout(r, 300));
    t = f.render();
    assert.deepEqual(asked, ["/api/site/search?q=fa"]);
    const results = expand(t, (n) => n.props?.["data-testid"] === "quote-search-results")[0];
    const buttons = nodes(results, (n) => n.type === "button");
    assert.equal(buttons.length, 5, "cinq au plus");
    assert.doesNotMatch(text(results), /Famille 1(?!\d)/, "déjà choisi : exclu");
    buttons[0].props.onClick();
    assert.deepEqual(f.calls.refsAdded, [{ family_slug: "f2", family_name: "Famille 2" }]);
  } finally {
    globalThis.fetch = before;
  }
});

test("BB : conditions de vente en chargement, en panne (avec Réessayer) ou non publiées : trois messages distincts, envoi impossible", () => {
  const seen = {};
  for (const kind of ["loading", "network", "not_ready"]) {
    const h = hooks();
    let refreshed = 0;
    const real = load("components/cart/use-cart-preview.ts", { "@/components/cart/cart-provider": { useCart() {} }, "@/components/site/api": { previewCart() {} } });
    const mod = load("components/checkout/quote-flow.tsx", {
      react: h.react, "next/link": "a",
      "@/components/cart/cart-provider": { useCart: () => ({ ready: true, lines: CART, ackSequence: 9, acknowledge() {}, clear() {} }) },
      "@/components/checkout/quote-draft": { useQuoteDraft: () => ({ draft: { ack_sequence: 9, lines: DRAFT, refs: [] }, acknowledge() {}, removeLine() {}, clear() {}, copyCart() {}, addRef() {}, removeRef() {} }) },
      "@/components/cart/use-cart-preview": { quoteAllowed: real.quoteAllowed, belowMinimum: real.belowMinimum, usePreview: (lines) => ({ state: { kind: "ready", preview: { catalogue_sequence: 9, accepted: true, lines: lines.map((l) => pl(l)), total_amount: "10.00" } }, lines, stale: false, refresh() {} }) },
      "@/components/cart/cart-summary": { PreviewProblem: stub(() => null), StaleBanner: stub(() => null) },
      "@/components/cart/tax-totals": { TaxTotals: stub(() => null), taxAmounts: () => ({ amounts: { total_ttc: "12.00" } }) },
      "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind }, needsReconfirm: false, refresh: () => { refreshed += 1; } }) },
      "@/components/checkout/contact-fields": { EMPTY_CONTACT: {}, ContactFields: stub(() => null), ErrorSummary: stub(() => null), validateContact: () => ({}), contactBody: () => ({}) },
      "@/components/checkout/account-book-prefill": { useAccountBook: () => null },
      "@/components/site/use-opening-metrics": { useOpeningMetrics() {} },
      "@/components/checkout/result-panel": { ResultPanel: stub(() => null) },
      "@/components/checkout/submit": { RECONFIRM: new Set(), Submitter: class { send() { return assert.fail("aucun envoi"); } } },
    });
    h.reset();
    const t = mod.QuoteFlow({});
    seen[kind] = text(expand(t, (n) => n.props?.["data-testid"] === "submit-status")[0]);
    assert.equal(submitBtn(t).props.disabled, true, kind);
    const retry = expand(t, (n) => n.props?.["data-testid"] === "shop-network");
    assert.equal(retry.length, kind === "network" ? 1 : 0, `Réessayer seulement en panne (${kind})`);
    if (kind === "network") { nodes(retry[0], (n) => n.type === "button")[0].props.onClick(); assert.equal(refreshed, 1); }
  }
  assert.match(seen.loading, /Chargement des conditions de vente/);
  assert.match(seen.network, /ne se chargent pas/);
  assert.match(seen.not_ready, /ne sont pas publiées/);
  assert.doesNotMatch(seen.loading + seen.network, /ne sont pas publiées/);
});

test("CC : le motif de blocage indique un chemin qui marche ; « Reprendre » rajoute bien une ligne retirée du brouillon", () => {
  const t = flow({ draftLines: [line("PI-00000000B", "vert", 3)], codes: ["PRICE_WINDOW_UNAVAILABLE"], minimum: 5 }).render();
  assert.match(text(t), /Retirez la ligne, corrigez la quantité dans votre panier, puis « Reprendre les articles de mon panier »/);
  const Q = load("components/checkout/quote-draft.ts", {});
  const A = line("PI-00000000A", "rouge", 3);
  const draft = Q.replacedWith([A], 9);
  const removed = { ...draft, lines: [] };
  const again = Q.withCartCopied(removed, [{ ...A, quantity: 7 }], 9);
  assert.equal(again.added, 1);
  assert.equal(again.draft.lines[0].quantity, 7, "la quantité corrigée du panier");
});

// Remplace « P1 PARCOURS » (bandeau « J'ai vérifié les nouveaux prix ») : Q18-035/040, décision Owner, le bandeau est retiré. Même montage,
// catalogue ET conditions de vente changés : aucun bandeau à acquitter, l'envoi n'est pas bloqué ; le serveur retient ses propres prix (tests/bc4/28).
test("Q18-035/040 : catalogue et conditions de vente changés → ni bandeau « prix vérifiés » ni blocage, sur /devis comme sur /commande", () => {
  for (const file of ["components/checkout/quote-flow.tsx", "components/checkout/checkout-flow.tsx"]) {
    const h = hooks();
    const acks = { commerce: 0, lines: 0 };
    const real = load("components/cart/use-cart-preview.ts", { "@/components/cart/cart-provider": { useCart() {} }, "@/components/site/api": { previewCart() {} } });
    let banner = null;
    const mod = load(file, {
      react: h.react, "next/link": "a",
      "@/components/cart/cart-provider": { useCart: () => ({ ready: true, lines: DRAFT, ackSequence: 9, acknowledge: () => { acks.lines += 1; }, clear() {} }) },
      "@/components/checkout/quote-draft": { useQuoteDraft: () => ({ draft: { ack_sequence: 9, lines: DRAFT, refs: [] }, acknowledge: () => { acks.lines += 1; }, removeLine() {}, clear() {}, copyCart() {}, addRef() {}, removeRef() {} }) },
      "@/components/cart/use-cart-preview": { quoteAllowed: real.quoteAllowed, belowMinimum: real.belowMinimum, usePreview: (lines) => ({ state: { kind: "ready", preview: { catalogue_sequence: 9, accepted: true, lines: lines.map((l) => pl(l)), total_amount: "10.00" } }, lines, stale: true, refresh() {} }) },
      "@/components/cart/cart-summary": { CartLines: stub(() => null), PreviewProblem: stub(() => null) },
      "@/components/cart/tax-totals": { TaxTotals: stub(() => null), allPricedHt: () => true, taxAmounts: () => ({ amounts: { total_ttc: "12.00" } }) },
      "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind: "ready", commerce: { ...SHOP, payment: { cheque: { label: "Chèque", instructions: "x" }, virement: { label: "Virement", instructions: "x" }, mandat_administratif: { label: "Mandat", instructions: "x" } } } }, needsReconfirm: true, acknowledge: () => { acks.commerce += 1; }, refresh() {} }) },
      "@/components/checkout/contact-fields": { EMPTY_CONTACT: {}, ContactFields: stub(() => null), ErrorSummary: stub(() => null), validateContact: () => ({}), contactBody: () => ({}) },
      "@/components/checkout/account-book-prefill": { BookPicker: stub(() => null), useAccountBook: () => null },
      "@/components/site/use-opening-metrics": { useOpeningMetrics() {} },
      "@/components/checkout/result-panel": { ResultPanel: stub(() => null) },
      "@/components/checkout/submit": { RECONFIRM: new Set(), Submitter: class { send() { return assert.fail("aucun envoi"); } } },
    });
    h.reset();
    const t = file.includes("quote") ? mod.QuoteFlow({}) : mod.CheckoutFlow({ mode: "order" });
    assert.equal(expand(t, (n) => typeof n.type === "function" && n.type.stub && n.props?.onAck).length, 0, `${file} : aucun bandeau à acquitter`);
    assert.doesNotMatch(JSON.stringify(expand(t, (n) => typeof n === "string" || typeof n?.props?.children === "string").map((n) => n?.props?.children ?? n)), /vérifiez d'abord les nouveaux prix/);
    const submit = expand(t, (n) => n.type === "button" && n.props?.type === "submit")[0];
    assert.ok(submit, `${file} : bouton d'envoi`);
    assert.equal(submit.props.disabled, false, `${file} : envoi non bloqué`);
    assert.equal(acks.commerce + acks.lines, 0, `${file} : rien à acquitter`);
    void banner;
  }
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
    "@/components/cart/cart-summary": { CartLines: () => null, PreviewProblem: () => null },
    "@/components/cart/tax-totals": { TaxTotals: () => null },
    "@/components/cart/use-cart-preview": { quoteAllowed: () => true, useCartPreview: () => ({ state: { kind: "ready", preview: { catalogue_sequence: 10, accepted: false, lines: CART.map((l) => pl(l)) } }, lines: CART, stale: false, refresh() {} }) },
    "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind: "loading" }, needsReconfirm: false }) },
    "@/components/checkout/quote-draft": { QUOTE_REFUSED: "refus", startQuote: (l, s) => { started.push([l, s]); return true; } },
    "@/components/cart/use-line-images": { useLineImages: () => ({}) },
  });
  const tree = mod.CartView();
  const go = byTestId(tree, "go-quote");
  assert.equal(go.length, 1);
  assert.equal(go[0].props.href, "/devis", "URL inchangée");
  go[0].props.onClick({ preventDefault: () => assert.fail("navigation empêchée") });
  assert.deepEqual(started, [[CART, 9]]);
  assert.deepEqual(cartCalls, [], "aucune mutation du panier");
});
