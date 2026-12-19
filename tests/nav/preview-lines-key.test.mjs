// Aperçu serveur (usePreview) : les lignes comptent par leur CONTENU (article, axes, quantité), pas par l'identité du tableau.
// Cas réel (gate PC sur 8c03e460, order-flow « catalogue changé avant l'envoi quote ») : « J'ai vérifié les nouveaux prix » réécrit le brouillon de devis
// (ack_sequence), qui est relu en un NOUVEAU tableau de lignes identiques ; l'aperçu repartait (chargement, 300 ms d'attente) et « Envoyer » restait désactivé
// pendant ce temps, alors que l'utilisateur venait de confirmer ces prix-là. La commande (lignes du panier inchangées) ne le faisait pas.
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

/** Crochets minimaux : état et mémos par position, effets relancés seulement si une dépendance change (Object.is), comme React. */
function hooks() {
  const slots = [];
  let cursor = 0;
  let runs = 0;
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
  const react = {
    ...React,
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial; return [slots[i], () => {}]; },
    useCallback(fn) { const i = cursor++; if (!(i in slots)) slots[i] = fn; return slots[i]; },
    useMemo(fn, deps) { const i = cursor++; if (!(i in slots) || changed(slots[i].deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useEffect(_fn, deps) { const i = cursor++; if (!(i in slots) || changed(slots[i], deps)) { runs += 1; slots[i] = deps; } },
  };
  return { react, render: (f) => { cursor = 0; return f(); }, runs: () => runs };
}

const line = (key, quantity) => ({ public_item_key: key, variant_axes: { coloris: "vert" }, quantity, family_name: "Banc", family_slug: "banc", axes: [{ label: "Coloris", value: "vert" }] });

test("usePreview : un nouveau tableau de lignes IDENTIQUES ne relance pas l'aperçu ; une quantité ou un article changé le relance", () => {
  const h = hooks();
  const { usePreview } = load("components/cart/use-cart-preview.ts", {
    react: h.react,
    "@/components/cart/cart-provider": { useCart: () => assert.fail("non appelé") },
    "@/components/site/api": { previewCart: () => assert.fail("pas de réseau") },
  });
  h.render(() => usePreview([line("PI-00000000A", 2)], true, 9));
  assert.equal(h.runs(), 1, "premier aperçu");
  h.render(() => usePreview([line("PI-00000000A", 2)], true, 9));
  assert.equal(h.runs(), 1, "brouillon relu après « J'ai vérifié » : mêmes lignes, aucun nouvel aperçu");
  h.render(() => usePreview([line("PI-00000000A", 3)], true, 9));
  assert.equal(h.runs(), 2, "quantité changée : nouvel aperçu");
  h.render(() => usePreview([line("PI-00000000B", 3)], true, 9));
  assert.equal(h.runs(), 3, "article changé : nouvel aperçu");
  h.render(() => usePreview([line("PI-00000000B", 3), line("PI-00000000A", 1)], true, 9));
  assert.equal(h.runs(), 4, "ligne ajoutée : nouvel aperçu");
});
