// Q18-012 — GET /apercu/<id>/pdf : un PDF pour l'aperçu PDF vivant, 404 pour tout le reste. Base et réglages simulés, données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const stubs = { "@/lib/site-shop/source": { getShopSettings: async () => ({ legalNotice: "" }) } };
const cache = new Map();
function read(filename) {
  if (cache.has(filename)) return cache.get(filename).exports;
  const module = { exports: {} };
  cache.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022, resolveJsonModule: true } }).outputText;
  new Function("require", "module", "exports", code)((name) => {
    if (name in stubs) return stubs[name];
    if (!name.startsWith("@/") && !name.startsWith(".")) return require(name);
    const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
    const found = [base, `${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
    if (found === undefined) throw new Error(`module introuvable : ${name}`);
    return found.endsWith(".json") ? JSON.parse(fs.readFileSync(found, "utf8")) : read(found);
  }, module, module.exports);
  return module.exports;
}
const { createPreviewPdfHandler } = read(path.join(root, "lib/site-preview/pdf-route.ts"));

const doc = (contract_version) => ({
  contract_version,
  family: { name: "Banc inventé", description_short: null, description_long: null, image_main_sha256: null, axes: [], category_path: [], characteristics: [], delivery_delay: null, documents: [],
    items: [{ variant_axes: {}, media_refs: [], characteristics: [] }] },
  media: [],
  pdf_layout: { blocks: ["prix"], font: "Helvetica", extra_photos: 0, retention_days: 0, contact: null },
});
const pool = (document) => () => ({ async query() { return { rows: document ? [{ content_bytes: Buffer.from(JSON.stringify(document)) }] : [] }; } });
const get = (document) => createPreviewPdfHandler(pool(document))(new Request("http://site.invalid/apercu/x/pdf"), "0".repeat(32));

test("Q18-012 : l'aperçu PDF vivant répond un PDF, jamais en cache ni indexé", async () => {
  const answer = await get(doc("site_content_preview_family_pdf.v1"));
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get("content-type"), "application/pdf");
  assert.equal(answer.headers.get("cache-control"), "no-store");
  assert.match(answer.headers.get("x-robots-tag"), /noindex/);
  assert.equal(Buffer.from(await answer.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
});

test("Q18-012 : expiré, inconnu ou aperçu d'une autre sorte : 404", async () => {
  assert.equal((await get(null)).status, 404);
  assert.equal((await get(doc("site_content_preview_family.v1"))).status, 404);
});

test("Q18-012 (relecture QA) : la fiche publique et la fiche d'aperçu partagent la limite de fabrications en cours", async () => {
  const { MAX_PARALLEL, processPdfGate } = read(path.join(root, "lib/site-pdf/http.ts"));
  const gate = processPdfGate();
  gate.active = MAX_PARALLEL; // une autre fiche est en cours de fabrication
  try {
    assert.equal((await get(doc("site_content_preview_family_pdf.v1"))).status, 503);
  } finally {
    gate.active = 0;
  }
  assert.match(fs.readFileSync(path.join(root, "app/api/site/families/[key]/pdf/route.ts"), "utf8"), /processPdfGate\(\)/);
});
