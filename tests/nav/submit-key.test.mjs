// Revue QA de Q18-035/040, P3-a : la clé d'envoi (idempotence) ne dépend que de ce que le serveur garde (lignes, quantités, contact, règlement…),
// jamais des montants ni de la séquence, que le serveur réécrit. Réponse perdue puis prix changé : MÊME clé, donc une seule commande. Valeurs inventées.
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


function harness() {
  const store = new Map();
  globalThis.window = { sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) } };
  const posted = [];
  let n = 0;
  const api = { newIdempotencyKey: (kind) => `${kind}:cle:${String(++n).padStart(4, "0")}`, postJson: async (path, body) => { posted.push(body); return { network: true }; } };
  const reload = () => load("components/checkout/submit.ts", { "@/components/site/api": api });
  return { posted, reload };
}
const order = (unit, sequence, quantity = 10) => ({
  contract_version: "site_business.v1", kind: "order", catalogue_sequence: sequence, currency: "EUR", contact: { contact_name: "Contact inventé", email: "a@example.invalid", organisation_name: "Mairie inventée", phone: null },
  total_amount: (Number(unit) * quantity).toFixed(2),
  lines: [{ public_item_key: "PI-000000CHJ", variant_axes: {}, quantity, rate_id: "R-1", unit_amount: unit, line_total: (Number(unit) * quantity).toFixed(2) }],
});
const extras = (ttc) => ({ commerce_sequence: 1, privacy_notice: "m1", website: "", total_ttc: ttc, payment_method: "virement", terms: { accepted: true, cgv_version: "c1" } });
const keyOf = (body) => body.request.idempotency_key;

test("réponse perdue, page rechargée, prix et séquence changés : la même clé est renvoyée (une seule commande côté serveur)", async () => {
  const h = harness();
  await new (h.reload().Submitter)().send("/api/site/order", order("11.00", 7), extras("132.00"));
  await new (h.reload().Submitter)().send("/api/site/order", order("12.00", 8), extras("144.00"));
  assert.equal(h.posted.length, 2);
  assert.equal(keyOf(h.posted[1]), keyOf(h.posted[0]));
  assert.equal(h.posted[1].request.lines[0].unit_amount, "12.00", "les montants envoyés restent ceux de l'écran (le serveur les ignore)");
});

test("même onglet, réponse perdue puis prix changé : même clé", async () => {
  const h = harness();
  const s = new (h.reload().Submitter)();
  await s.send("/api/site/order", order("11.00", 7), extras("132.00"));
  await s.send("/api/site/order", order("13.00", 9), extras("156.00"));
  assert.equal(keyOf(h.posted[1]), keyOf(h.posted[0]));
});

test("autre contenu (quantité changée) : nouvelle clé, jamais un rejeu d'une autre commande", async () => {
  const h = harness();
  const s = new (h.reload().Submitter)();
  await s.send("/api/site/order", order("11.00", 7, 10), extras("132.00"));
  await s.send("/api/site/order", order("11.00", 7, 11), extras("145.20"));
  assert.notEqual(keyOf(h.posted[1]), keyOf(h.posted[0]));
});
