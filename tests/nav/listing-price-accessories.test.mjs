// Prix « à partir de » des cartes, du tri, du filtre et de la recherche (V5, spec 01 §5.4 et 02 §9.2) : dans une famille mixte, seuls les articles
// du produit principal comptent, jamais un accessoire ; une famille d'accessoires seuls garde son prix.
// Génération de départ = fixture C0 F_SELL_WINDOWS (snapshot_s7) : ses deux Items reçoivent en mémoire l'axe « type » (Produit / Accessoire) ;
// à l'instant choisi, le produit est à 10.00 (palier 20) et l'accessoire, moins cher, à 5.25.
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
const { familyPrice, familyUnpriced } = load("lib/site-catalog/listing-price.ts");
const { listFamilies, parseListingQuery } = load("lib/site-catalog/listing.ts");

const NOW = "2026-10-20T09:00:00Z";
const PRODUCT = "PI-000000CHJ"; // paliers 1 / 10 / 20 → le plus bas : 10.00
const ACCESSORY = "PI-000000CJS"; // 5.25, moins cher que le produit
const TYPE = [{ axis_key: "type", label: "Type" }];

function generation() {
  const doc = JSON.parse(fs.readFileSync(path.join(root, "c0/fixtures/documents/F_SELL_WINDOWS/snapshot_s7.json"), "utf8"));
  for (const f of doc.families) for (const i of f.items) {
    if (i.public_item_key === PRODUCT) i.variant_axes = { type: "Produit" };
    if (i.public_item_key === ACCESSORY) i.variant_axes = { type: "Accessoire" };
  }
  return { snapshot: doc, status: "ACTIVE" };
}
const g = generation();
const catalog = { c0Generation: g };
const itemOf = (key) => {
  const raw = g.snapshot.families.flatMap((f) => f.items).find((i) => i.public_item_key === key);
  return { public_item_key: key, variant_axes: raw.variant_axes, windows: raw.public_sell_price_windows };
};
const family = (slug, keys, axes = TYPE) => ({ name: slug, slug, axes, items: keys.map(itemOf) });

test("contrôle de la fixture : l'accessoire seul est bien moins cher que le produit seul", () => {
  assert.equal(familyPrice(catalog, family("produit-seul", [PRODUCT]), NOW).amount, "10.00");
  assert.equal(familyPrice(catalog, family("accessoire-seul", [ACCESSORY]), NOW).amount, "5.25");
});

test("famille mixte : le prix « à partir de » est celui du produit principal, jamais celui d'un accessoire moins cher", () => {
  // L'ordre des Items ne change rien : l'accessoire peut venir avant le produit.
  for (const keys of [[PRODUCT, ACCESSORY], [ACCESSORY, PRODUCT]]) {
    const p = familyPrice(catalog, family("mixte", keys), NOW);
    assert.equal(p.amount, "10.00", keys.join(" + "));
  }
});

test("famille d'accessoires seuls : elle garde son prix (elle ne devient ni « Sur devis » ni invisible)", () => {
  const p = familyPrice(catalog, family("accessoires", [ACCESSORY]), NOW);
  assert.equal(p.amount, "5.25");
});

test("sans axe « type » publié, une valeur « Accessoire » ailleurs ne classe rien : tous les Items comptent, comme avant", () => {
  assert.equal(familyPrice(catalog, family("sans-axe", [PRODUCT, ACCESSORY], []), NOW).amount, "5.25");
});

test("produit principal entièrement sur devis, accessoire chiffré : la famille est « Sur devis », jamais au prix de l'accessoire", () => {
  // Toutes les fenêtres du produit passent en « rq- » (montant de convention 0.01), comme le fait la Factory pour un prix sur devis.
  const q = generation();
  for (const w of q.snapshot.families.flatMap((f) => f.items).find((i) => i.public_item_key === PRODUCT).public_sell_price_windows) {
    w.rate_id = `rq-${w.rate_id}`;
    w.unit_amount = "0.01";
  }
  const at = (key) => {
    const raw = q.snapshot.families.flatMap((f) => f.items).find((i) => i.public_item_key === key);
    return { public_item_key: key, variant_axes: raw.variant_axes, windows: raw.public_sell_price_windows };
  };
  const qCatalog = { c0Generation: q };
  const mixed = { name: "mixte-devis", slug: "mixte-devis", axes: TYPE, items: [at(ACCESSORY), at(PRODUCT)] };
  assert.equal(familyPrice(qCatalog, mixed, NOW), null, "« Sur devis » : aucun montant");
  // L'accessoire, lui, reste chiffré (sa propre famille d'accessoires seuls garde 5.25).
  assert.equal(familyPrice(qCatalog, { name: "a", slug: "a", axes: TYPE, items: [at(ACCESSORY)] }, NOW).amount, "5.25");
  // Ni le filtre ni le tri ne la placent au prix de l'accessoire ou à 0.01.
  const cheap = listFamilies([mixed], parseListingQuery({ prix_min: "0", prix_max: "6" }), (f) => familyPrice(qCatalog, f, NOW));
  assert.equal(cheap.total, 0);
});

test("filtre et tri par prix : une famille mixte n'est ni trouvée ni classée au prix de son accessoire", () => {
  const mixed = family("mixte", [PRODUCT, ACCESSORY]);
  const other = { ...family("autre", [PRODUCT]), slug: "autre" };
  const priceOf = (f) => familyPrice(catalog, f, NOW);
  const cheap = listFamilies([mixed], parseListingQuery({ prix_min: "5", prix_max: "6" }), priceOf);
  assert.equal(cheap.total, 0, "5 → 6 € : le prix de l'accessoire ne fait pas trouver la famille mixte");
  const found = listFamilies([mixed], parseListingQuery({ prix_min: "10", prix_max: "10" }), priceOf);
  assert.equal(found.total, 1);
  const accessoriesOnly = family("accessoires", [ACCESSORY]);
  const sorted = listFamilies([mixed, accessoriesOnly, other], parseListingQuery({ tri: "prix-croissant" }), priceOf);
  assert.deepEqual(sorted.rows.map((r) => [r.family.slug, r.price.amount]), [["accessoires", "5.25"], ["mixte", "10.00"], ["autre", "10.00"]]);
});

// Seuil « Dès N » et minimum (PARCOURS P2, spec 01 §5.4) : le palier de la ligne retenue, et le plus petit palier publié du produit, jamais un calcul.
test("seuil : le palier de la ligne retenue pour le prix « à partir de » ; aucun seuil quand le prix vaut dès 1", () => {
  const p = familyPrice(catalog, family("produit", [PRODUCT]), NOW);
  assert.deepEqual([p.amount, p.threshold, p.minimum], ["10.00", 20, undefined], "10.00 est le prix du palier 20 ; le produit se commande dès 1");
  const a = familyPrice(catalog, family("accessoire", [ACCESSORY]), NOW);
  assert.deepEqual([a.amount, a.threshold, a.minimum], ["5.25", undefined, undefined]);
  // Mixte : le seuil est celui du produit, pas celui de l'accessoire.
  assert.equal(familyPrice(catalog, family("mixte", [ACCESSORY, PRODUCT]), NOW).threshold, 20);
});

function onlyTierFive() {
  // L'accessoire perd sa fenêtre « dès 1 » : il ne reste que le palier 5 (4.75), en vigueur à partir du 01/11/2026.
  const q = generation();
  const raw = q.snapshot.families.flatMap((f) => f.items).find((i) => i.public_item_key === ACCESSORY);
  raw.public_sell_price_windows = raw.public_sell_price_windows.filter((w) => w.rate_id === "R-402-F");
  raw.variant_axes = {};
  return { c0Generation: q, item: { public_item_key: ACCESSORY, variant_axes: {}, windows: raw.public_sell_price_windows } };
}

test("minimum : plus petit palier publié du produit (5), dit avec le seuil", () => {
  const { c0Generation, item } = onlyTierFive();
  const p = familyPrice({ c0Generation }, { name: "lot", slug: "lot", axes: [], items: [item] }, "2026-11-15T00:00:00Z");
  assert.deepEqual([p.amount, p.threshold, p.minimum], ["4.75", 5, 5]);
});

test("sans prix : « Sur devis » (produit publié sur devis) et « aucun prix en cours » (fenêtre pas encore ouverte) sont distingués", () => {
  const { c0Generation, item } = onlyTierFive();
  const before = { name: "futur", slug: "futur", axes: [], items: [item] };
  assert.equal(familyPrice({ c0Generation }, before, NOW), null, "le 20/10, le palier 5 n'est pas encore en vigueur");
  assert.equal(familyUnpriced({ c0Generation }, before, NOW), "UNAVAILABLE");
  // Produit entièrement « rq- » avec un accessoire chiffré : « Sur devis ».
  const q = generation();
  for (const w of q.snapshot.families.flatMap((f) => f.items).find((i) => i.public_item_key === PRODUCT).public_sell_price_windows) { w.rate_id = `rq-${w.rate_id}`; w.unit_amount = "0.01"; }
  const at = (key) => { const raw = q.snapshot.families.flatMap((f) => f.items).find((i) => i.public_item_key === key); return { public_item_key: key, variant_axes: raw.variant_axes, windows: raw.public_sell_price_windows }; };
  const mixed = { name: "m", slug: "m", axes: TYPE, items: [at(ACCESSORY), at(PRODUCT)] };
  assert.equal(familyPrice({ c0Generation: q }, mixed, NOW), null);
  assert.equal(familyUnpriced({ c0Generation: q }, mixed, NOW), "QUOTE_ONLY");
});
