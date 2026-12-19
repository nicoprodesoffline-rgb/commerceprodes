// escape.ui du 14/12 (PC à aee24600, reproduit sur le Mac) : sur /panier et /commande, GET /api/site/commerce répondait 503 en 9 ms, mais la page n'en lisait jamais
// le corps. Le navigateur gardait alors la requête OUVERTE (aucune entrée de performance), et l'attente « réseau calme » ne finissait jamais. Une réponse en erreur
// se lit jusqu'au bout, comme une réponse réussie. Mêmes règles pour la lecture des familles (PRODUIT), qui laissait de même le corps d'un 503 ou d'un 500.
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
  const localRequire = (name) => (name in stubs ? stubs[name] : require(name));
  new Function("require", "module", "exports", code)(localRequire, module, module.exports);
  return module.exports;
}

/** Fait tourner l'effet d'un crochet avec `fetch` remplacé par `response` ; renvoie le dernier état posé. */
async function run(file, call, response) {
  let state = null;
  const effects = [];
  const react = { useState: (init) => [init, (v) => { state = v; }], useEffect: (f) => { effects.push(f); }, useCallback: (f) => f };
  const mod = load(file, { react });
  const saved = globalThis.fetch;
  globalThis.fetch = async () => response;
  globalThis.window = { localStorage: { getItem: () => null, setItem() {} } };
  try {
    call(mod);
    for (const f of effects) f();
    for (let i = 0; i < 50 && (state === null || state.kind === "loading" || state.status === "loading"); i++) await new Promise((r) => setTimeout(r, 0));
  } finally {
    globalThis.fetch = saved;
    delete globalThis.window;
  }
  return state;
}

test("useCommerce : un 503 est lu jusqu'au bout (sinon la requête reste ouverte dans le navigateur) ; l'avis reste « panne »", async () => {
  const response = new Response(JSON.stringify({ ready: false }), { status: 503, headers: { "content-type": "application/json" } });
  const state = await run("components/checkout/use-commerce.ts", (m) => m.useCommerce(), response);
  assert.deepEqual(state, { kind: "network" });
  assert.equal(response.bodyUsed, true, "corps du 503 lu");
});

test("useFamilies : un 503 (catalogue indisponible) et un 500 sont lus jusqu'au bout ; les états restent « indisponible » et « erreur »", async () => {
  const unavailable = new Response(JSON.stringify({ error: "CATALOG_UNAVAILABLE" }), { status: 503, headers: { "content-type": "application/json" } });
  assert.deepEqual(await run("components/site/use-families.ts", (m) => m.useFamilies(["a"]), unavailable), { status: "unavailable" });
  assert.equal(unavailable.bodyUsed, true, "corps du 503 lu");
  const broken = new Response("<html>erreur</html>", { status: 500, headers: { "content-type": "text/html" } });
  assert.deepEqual(await run("components/site/use-families.ts", (m) => m.useFamilyItems(["a"]), broken), { status: "error" });
  assert.equal(broken.bodyUsed, true, "corps du 500 lu");
});

// Même défaut, non déclenché jusqu'ici (EC, 14/12) : panier du compte (GET 401, 404, 503 ; POST 401, 404), carnet d'adresses (!ok), recherche de l'en-tête (!ok).
// Chaque réponse en erreur est lue jusqu'au bout ; les états restent ceux d'avant.
function loadDeep(file, stubs = {}) {
  const cache = new Map();
  const read = (filename) => {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const localRequire = (name) => {
      if (name in stubs) return stubs[name];
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        for (const ext of [".ts", ".tsx"]) { try { readFileSync(base + ext); return read(base + ext); } catch {} }
      }
      return require(name);
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  };
  return read(path.join(root, file));
}
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
/** Monte un composant ou un crochet avec de vrais rendus successifs : état, références, mémos, effets selon leurs dépendances. */
function mount(render) {
  const slots = [];
  let cursor = 0, dirty = false, queue = [];
  const react = {
    createContext: (v) => ({ Provider: "provider", _v: v }), useContext: (c) => c._v, useId: () => "id",
    useState(init) { const i = cursor++; if (!(i in slots)) slots[i] = typeof init === "function" ? init() : init; return [slots[i], (v) => { const n = typeof v === "function" ? v(slots[i]) : v; if (!Object.is(n, slots[i])) { slots[i] = n; dirty = true; } }]; },
    useRef(init) { const i = cursor++; if (!(i in slots)) slots[i] = { current: init }; return slots[i]; },
    useMemo(f, deps) { const i = cursor++; if (!(i in slots) || !same(slots[i].deps, deps)) slots[i] = { v: f(), deps }; return slots[i].v; },
    useCallback(f, deps) { return react.useMemo(() => f, deps); },
    useEffect(f, deps) { const i = cursor++; const prev = slots[i]; if (!prev || !deps || !same(prev.deps, deps)) { slots[i] = { deps, cleanup: prev?.cleanup }; queue.push(() => { slots[i].cleanup?.(); slots[i].cleanup = f(); }); } },
  };
  const pass = () => { cursor = 0; dirty = false; queue = []; const out = render(react); for (const e of queue) e(); return out; };
  return { react, pass, async settle(ms = 0) { let out = pass(); for (let n = 0; n < 40; n++) { await new Promise((r) => setTimeout(r, ms)); if (dirty || queue.length) out = pass(); } return out; } };
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
function storage(entries) {
  const m = new Map(Object.entries(entries));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
async function withBrowser(fetchImpl, local, fn) {
  const saved = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  globalThis.window = { localStorage: storage(local), addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  globalThis.document = { activeElement: null, addEventListener() {}, removeEventListener() {} };
  try { return await fn(); } finally { globalThis.fetch = saved; delete globalThis.window; delete globalThis.document; }
}
const DRAFT_LINE = { public_item_key: "PI-00000000A", variant_axes: { coloris: "rouge" }, quantity: 1, family_name: "Banc inventé", family_slug: "banc-invente", axes: [] };

test("panier du compte : GET 401, 404, 503 et POST 401, 404 sont lus jusqu'au bout ; l'état reste celui d'avant (fin, désactivation, indisponible)", async () => {
  const { CART_KEY, HINT_KEY } = loadDeep("lib/site-accounts/cart-sync.ts");
  const local = { [HINT_KEY]: "1", [CART_KEY]: JSON.stringify({ lines: [DRAFT_LINE], ack_sequence: 3 }) };
  const provider = (react) => {
    const mod = loadDeep("components/cart/cart-provider.tsx", { react, "@/lib/site-metrics/browser": { emitMetric() {} } });
    let api = null;
    const tree = mod.CartProvider({ children: null });
    api = tree.props.value;
    return api;
  };
  for (const status of [401, 404, 503]) {
    const responses = [];
    const api = await withBrowser(async () => { const r = json(status, { error: "x" }); responses.push(r); return r; }, local, () => mount(provider).settle());
    assert.ok(responses.length >= 1, `GET ${status} appelé`);
    assert.ok(responses.every((r) => r.bodyUsed), `GET ${status} : corps lu`);
    assert.equal(api.accountSync.status, status === 503 ? "unavailable" : "off", `GET ${status} : état`);
  }
  for (const status of [401, 404]) {
    const posts = [];
    const api = await withBrowser(async (_url, init) => {
      if (init?.method === "POST") { const r = json(status, { error: "x" }); posts.push(r); return r; }
      return json(200, { owner: "o1", revision: 1, ack_sequence: null, lines: [] });
    }, local, () => mount(provider).settle());
    assert.equal(posts.length, 1, `POST ${status} envoyé (panier de l'appareil poussé vers un compte vide)`);
    assert.equal(posts[0].bodyUsed, true, `POST ${status} : corps lu`);
    assert.equal(api.accountSync.status, "off", `POST ${status} : état`);
  }
});

test("carnet d'adresses : une réponse en erreur est lue jusqu'au bout ; rien n'est prérempli", async () => {
  for (const status of [401, 500, 503]) {
    const response = json(status, { error: "x" });
    const m = mount((react) => loadDeep("components/checkout/account-book-prefill.tsx", { react }).useAccountBook(true, "order", { contact: {}, delivery: {}, billing: {}, billingOther: false }, { setContact() { assert.fail("prérempli"); }, setDelivery() {}, setBilling() {}, setBillingOther() {} }));
    const book = await withBrowser(async () => response, {}, () => m.settle());
    assert.equal(book, null, `${status} : aucun carnet`);
    assert.equal(response.bodyUsed, true, `${status} : corps lu`);
  }
});

test("recherche de l'en-tête : une réponse en erreur est lue jusqu'au bout ; l'avis d'échec reste", async () => {
  for (const status of [500, 503]) {
    const response = json(status, { error: "x" });
    let shown = "";
    const m = mount((react) => {
      const mod = loadDeep("components/layout/live-search.tsx", {
        react, "next/link": "a", "next/navigation": { useSearchParams: () => new URLSearchParams("q=banc") },
        "@/components/layout/icons": { Icon: () => null }, "@/components/site/media-image": { MediaImage: () => null },
      });
      const tree = mod.LiveSearch();
      shown = JSON.stringify(tree, (k, v) => (typeof v === "function" || k === "_owner" || k === "_store" ? undefined : v));
      return tree;
    });
    await withBrowser(async () => response, {}, () => m.settle(15));
    assert.equal(response.bodyUsed, true, `${status} : corps lu`);
    assert.match(shown, /Suggestions indisponibles/, `${status} : l'avis d'échec reste`);
  }
});
