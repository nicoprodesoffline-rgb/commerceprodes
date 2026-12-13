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
    if (name.startsWith("@/")) return load(name.slice(2) + ".ts", stubs);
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
