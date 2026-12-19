// P2-2 PARCOURS (accord EC du 13/12) : base en panne ≠ conditions de vente non publiées.
// La route répond 503 (même corps NOT_READY) quand la lecture lève, 200 ready:false quand rien n'est publié ; le client traite un 503 comme la panne réseau (« Réessayer »).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function load(file, stubs = {}) {
  const filename = path.join(root, file);
  const code = ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  const localRequire = (name) => {
    if (name in stubs) return stubs[name];
    if (name.startsWith("@/") || name.startsWith(".")) {
      const rel = name.startsWith("@/") ? name.slice(2) : path.relative(root, path.resolve(path.dirname(filename), name));
      for (const ext of [".ts", ".tsx"]) { try { readFileSync(path.join(root, rel + ext)); return load(rel + ext, stubs); } catch (e) { if (e.code !== "ENOENT") throw e; } }
    }
    return require(name);
  };
  new Function("require", "module", "exports", code)(localRequire, module, module.exports);
  return module.exports;
}
const route = (read) => load("app/api/site/commerce/route.ts", {
  "@/lib/site-db/pool": { getPool: () => ({}) },
  "@/lib/site-commerce/store": { readActiveCommerce: read },
});

test("route : lecture en panne → 503, corps NOT_READY, jamais en cache", async () => {
  const res = await route(async () => { throw new Error("base absente"); }).GET();
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { ready: false }, "corps du contrat inchangé");
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("route : rien de publié → 200 ready:false (la boutique n'est pas prête, ce n'est pas une panne)", async () => {
  const res = await route(async () => null).GET();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ready: false });
});

async function hookState(response) {
  let state = null;
  let effect = null;
  const react = {
    useState: (init) => [init, (v) => { state = v; }],
    useEffect: (f) => { effect = f; },
    useCallback: (f) => f,
  };
  const { useCommerce } = load("components/checkout/use-commerce.ts", { react });
  const saved = globalThis.fetch;
  globalThis.fetch = async () => response;
  globalThis.window = { localStorage: { getItem: () => null, setItem() {} } };
  try {
    useCommerce();
    effect();
    for (let i = 0; i < 20 && state === null; i++) await new Promise((r) => setTimeout(r, 0));
  } finally {
    globalThis.fetch = saved;
    delete globalThis.window;
  }
  return state;
}
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("client : 503 → panne (Réessayer), jamais « non publiées » ; 200 ready:false → non publiées", async () => {
  assert.deepEqual(await hookState(reply(503, { ready: false })), { kind: "network" });
  assert.deepEqual(await hookState(reply(200, { ready: false })), { kind: "not_ready" });
});

test("commande : conditions en chargement, en panne ou non publiées → trois avis distincts ; « pas prête » seulement si rien n'est publié ; pas d'alerte au chargement", async () => {
  const React = (await import("react")).default;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const LINE = { public_item_key: "PI-00000000A", variant_axes: { coloris: "rouge" }, quantity: 1, family_name: "Banc inventé", family_slug: "banc-invente", axes: [] };
  const preview = { persistence: "NONE", catalogue_sequence: 9, instant_utc: "x", accepted: true, outcome: "SELECTED", error_codes: [], currency: "EUR", total_amount: "1.00", lines: [] };
  const render = (kind) => {
    const refreshed = [];
    const { CheckoutFlow } = load("components/checkout/checkout-flow.tsx", {
      "next/link": ({ children, href }) => React.createElement("a", { href }, children),
      "@/components/cart/cart-provider": { useCart: () => ({ ready: true, lines: [LINE], ackSequence: 9, acknowledge() {}, clear() {} }) },
      "@/components/cart/cart-summary": { CartLines: () => null, PreviewProblem: () => null, StaleBanner: () => null },
      "@/components/cart/use-line-images": { useLineImages: () => ({}) },
      "@/components/cart/tax-totals": { TaxTotals: () => null, allPricedHt: () => true, taxAmounts: () => ({ amounts: null }) },
      "@/components/cart/use-cart-preview": { usePreview: () => ({ state: { kind: "ready", preview }, lines: [LINE], stale: false, refresh() {} }) },
      "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind }, needsReconfirm: false, acknowledge() {}, refresh: () => refreshed.push(1) }) },
      "@/components/checkout/account-book-prefill": { BookPicker: () => null, useAccountBook: () => null },
      "@/components/checkout/result-panel": { ResultPanel: () => null },
      "@/components/checkout/submit": { RECONFIRM: new Set(), Submitter: class {} },
    });
    return renderToStaticMarkup(React.createElement(CheckoutFlow, { mode: "order" })).replace(/&#x27;|&#39;/g, "'");
  };
  const loading = render("loading");
  assert.doesNotMatch(loading, /role="alert"/, "aucune alerte pendant le chargement");
  assert.doesNotMatch(loading, /pas prête|ne se chargent pas/);
  const network = render("network");
  assert.match(network, /Les conditions de vente ne se chargent pas/);
  assert.match(network, /Réessayer/);
  assert.doesNotMatch(network, /pas prête/, "une panne n'est pas « pas prête »");
  const notReady = render("not_ready");
  assert.match(notReady, /La boutique n'est pas prête/);
  assert.match(notReady, /ne sont pas encore publiées/);
  assert.doesNotMatch(notReady, /ne se chargent pas/);
});
