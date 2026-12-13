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
