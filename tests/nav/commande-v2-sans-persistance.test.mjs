// Constat de la répétition du 19/12 : sans SITE_BUSINESS_PERSISTENCE=postgresql, POST /api/site/order (et /quote) passait la génération v2 brute
// au C0 v1 → « generation snapshot is not a well-formed site_snapshot.v1 » → 500. Ce chemin lit désormais le v2 par la vue asV1, comme
// l'aperçu, le prix servi et le chemin persistant. Document : jeu d'essai C0 v2 (valeurs inventées).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function load(file) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
    const localRequire = (name) => {
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        return read([base, `${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f)));
      }
      return require(name);
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  }
  return read(path.join(root, file));
}
const { validateOrder, validateQuote } = load("lib/site-business/validate.ts");
const { Generation, selectPriceIn } = load("c0/ts/src/business.ts");
const { asV1 } = load("lib/site-catalog/v1-view.ts");

const V2 = path.join(root, "c0v2", "fixtures");
const c = JSON.parse(fs.readFileSync(path.join(V2, "cases", "V2_CATALOGUE", "v2_accepted.json"), "utf8")).input;
const snapshot = Object.freeze(JSON.parse(fs.readFileSync(path.join(V2, c.snapshot.$bytes), "utf8")));
const generation = { snapshot, status: "ACTIVE" };
const NOW = c.now_utc;
const item = snapshot.families.flatMap((f) => f.items).find((it) => (it.public_sell_price_windows ?? []).length > 0);
const enc = (o) => new TextEncoder().encode(JSON.stringify(o));
const contact = { organisation_name: "Mairie inventée", contact_name: "Contact inventé", email: "a@example.invalid", phone: null };

test("commande sans persistance sur une génération v2 : verdict C0 (pas d'exception, pas de 500), prix lu par la vue asV1", () => {
  assert.equal(snapshot.contract_version, "site_snapshot.v2");
  // Prix attendu : celui de la vue asV1 (ce que sert le site), calculé à part.
  const sel = selectPriceIn(new Generation({ snapshot: asV1(snapshot), status: "ACTIVE" }), item.public_item_key, item.variant_axes, 1, NOW);
  assert.equal(sel.accepted, true, JSON.stringify(sel.error_codes));
  const line = { selection: sel.selection, line_total: sel.selection.unit_amount };
  const request = { contract_version: "site_business.v1", kind: "order", idempotency_key: "order:v2:0001", catalogue_sequence: snapshot.catalogue_sequence, currency: "EUR", contact,
    total_amount: line.line_total, lines: [{ public_item_key: item.public_item_key, variant_axes: item.variant_axes, quantity: 1, rate_id: line.selection.rate_id, unit_amount: line.selection.unit_amount, line_total: line.line_total }] };
  const r = validateOrder({ bytes: enc(request), generation, catalogueSequence: snapshot.catalogue_sequence, nowUtc: NOW });
  assert.equal(r.status, 200, JSON.stringify(r.body.verdict).slice(0, 300));
  assert.equal(r.body.verdict.accepted, true);
  assert.equal(r.body.durable, false);
});

test("devis sans persistance sur une génération v2 : verdict C0, pas d'exception", () => {
  const request = { contract_version: "site_business.v1", kind: "quote_request", idempotency_key: "quote:v2:0001", catalogue_sequence: snapshot.catalogue_sequence, currency: "EUR", contact, message: null,
    lines: [{ public_item_key: item.public_item_key, variant_axes: item.variant_axes, quantity: 1, displayed: null }] };
  const r = validateQuote({ bytes: enc(request), generation, catalogueSequence: snapshot.catalogue_sequence, nowUtc: NOW });
  assert.ok(r.status < 500, `statut ${r.status}`);
  assert.ok(r.body.verdict && typeof r.body.verdict.accepted === "boolean");
});
