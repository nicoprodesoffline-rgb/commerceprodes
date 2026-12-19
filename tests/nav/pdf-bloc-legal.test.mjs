// Q18-014 : la fiche PDF reçoit le bloc légal du réglage publié `shop.legal_notice` ; sans lui, rien. Valeurs inventées, aucun serveur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = new URL("../../", import.meta.url);
function load(file, stubs) {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL(file, root), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("require", "module", "exports", code)((name) => (name in stubs ? stubs[name] : require(name)), module, module.exports);
  return module.exports;
}
const { parseShop } = load("lib/site-shop/settings.ts", {});

function resolver(shop) {
  const family = { public_family_key: "PF-X", name: "Potelet inventé", image_main_sha256: "", items: [], description_short: "", description_long: "", characteristics: [], primary_category_key: "c" };
  return load("lib/site-pdf/source.ts", {
    "@/components/site/format": { price: () => "" },
    "@/lib/site-catalog/page": { catalogOrNull: async () => ({ families: [family], c0Generation: { snapshot: {} } }) },
    "@/lib/site-catalog/listing-price": { familyPrice: () => null, familyUnpriced: () => "UNAVAILABLE" },
    "@/lib/site-catalog/clock": { serverNowUtc: () => "2026-12-18T10:00:00Z" },
    "@/lib/site-catalog/media-view": { mediaViews: () => new Map() },
    "@/lib/site-catalog/media-cache": { cachedMedia: () => null },
    "@/lib/site-catalog/source": { getCatalogSource: async () => ({}) },
    "@/lib/site-catalog/conditionnement": { lotValue: () => null },
    "@/lib/site-catalog/description": { descriptionRest: () => "" },
    "@/lib/site-catalog/family-lookup": { buyBoxItem: () => ({}) },
    "@/lib/site-catalog/variant-choice": { splitAccessories: (schema, items) => ({ schema, items, accessories: [] }) },
    "@/lib/site-catalog/merchandising": { deliveryDelayText: () => null },
    "@/lib/site-catalog/pastille": { isReservedLabel: () => false },
    "@/lib/site-catalog/view": { priceRows: () => [] },
    "@/components/site/catalog-views": { categoryCrumbs: () => [] },
    "@/lib/seo/seo": { publicOrigin: () => null },
    "@/lib/site-content/v2-source": { getActiveContentV2: async () => ({}) },
    "@/lib/site-shop/source": { getShopSettings: async () => parseShop({ shop }) },
    "./model": { pdfLayoutFromContent: () => ({ blocks: [], extra_photos: 0 }), pdfVariant: () => null, selectPhotos: () => [] },
    "./photo": { printablePhoto: () => null },
    "./variants": { pdfSections: () => ({ characteristics: [], variants: [] }) },
  }).resolveFamilyPdf;
}

test("réglage publié : le bloc légal arrive à la fiche, texte littéral et lignes conservées", async () => {
  const input = await resolver({ legal_notice: "Société Exemple <b>inventée</b>\nRCS Exemple 000" })("PF-X");
  assert.equal(input.legal, "Société Exemple <b>inventée</b>\nRCS Exemple 000");
});

test("réglage absent ou vide : aucun bloc légal", async () => {
  for (const shop of [{}, { legal_notice: "" }, { legal_notice: "   " }]) assert.ok(!(await resolver(shop)("PF-X")).legal, JSON.stringify(shop));
});
