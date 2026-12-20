// États commerciaux d'un article (décision de l'Owner du 18/12/2026, contrat c0v2 Factory ee4a7f8e1 ; lot E2, règles d'EC du 18/12) :
// « Prix sur demande » (on_request : la mention et le devis, jamais le panier) et « Temporairement indisponible » (unavailable : fiche visible,
// prix masqué, panier fermé, devis possible). Un article qui a un état n'a aucune fenêtre de prix.
// Carte et en-tête d'une famille : le plus bas prix des articles vendables ; sinon « Prix sur demande » si un article l'a, puis « Sur devis » (rq-),
// puis « Temporairement indisponible », puis « Prix non disponible ». Une seule source : familyUnpriced et les libellés de l'aide.
// Aucun serveur, aucune base ; données inventées, fixture C0 F_SELL_WINDOWS pour les prix.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);

/** Charge un module TS/TSX du dépôt (alias « @/ » et chemins relatifs), avec des remplaçants pour les modules nommés. */
function load(file, stubs = {}) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const localRequire = (name) => {
      if (name in stubs) return stubs[name];
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        const found = [base, `${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
        assert.ok(found, name);
        return read(found);
      }
      return require(name);
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  }
  return read(path.join(root, file));
}
function nodes(tree, predicate) {
  const found = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
}
const text = (node) => (typeof node === "string" || typeof node === "number" ? String(node) : React.Children.toArray(node?.props?.children).map(text).join(""));
const byTestId = (tree, id) => nodes(tree, (n) => n.props?.["data-testid"] === id);
/** Déplie les composants fonction (rendu statique sans état). */
const expand = (node) => {
  if (!node || typeof node !== "object") return node;
  if (typeof node.type === "function") return expand(node.type(node.props));
  const children = node.props?.children;
  if (children === undefined) return node;
  return { ...node, props: { ...node.props, children: Array.isArray(children) ? children.map(expand) : expand(children) } };
};
/** Le moteur de `useState` des tests : chaque appel garde sa place, les setters écrivent pour le rendu suivant. */
function hooks() {
  const values = [], setters = [];
  let cursor = 0;
  return {
    values, setters, reset() { cursor = 0; },
    react: { ...React, useEffect() {}, useId: () => "t", useRef: (current) => ({ current }), useState(initial) {
      const index = cursor++;
      if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
      setters[index] = (next) => { values[index] = typeof next === "function" ? next(values[index]) : next; };
      return [values[index], setters[index]];
    } },
  };
}

const { COMMERCIAL_STATE_LABEL } = load("lib/site-catalog/commercial-state.ts");
const ON_REQUEST = COMMERCIAL_STATE_LABEL.on_request;
const UNAVAILABLE = COMMERCIAL_STATE_LABEL.unavailable;

// --- Prix d'une famille, raison sans prix, filtre et tri (lib/site-catalog) ---------------------------------------------------------------------

const { familyPrice, familyUnpriced } = load("lib/site-catalog/listing-price.ts");
const { listFamilies, parseListingQuery } = load("lib/site-catalog/listing.ts");
const NOW = "2026-10-20T09:00:00Z";
const PRODUCT = "PI-000000CHJ"; // 10.00 à NOW (palier 20)
const OTHER = "PI-000000CJS"; // 5.25 à NOW
const TYPE = [{ axis_key: "type", label: "Type" }];
function generation(quoteOnly = false) {
  const doc = JSON.parse(fs.readFileSync(path.join(root, "c0/fixtures/documents/F_SELL_WINDOWS/snapshot_s7.json"), "utf8"));
  if (quoteOnly) for (const w of doc.families.flatMap((f) => f.items).find((i) => i.public_item_key === PRODUCT).public_sell_price_windows) {
    w.rate_id = `rq-${w.rate_id}`;
    w.unit_amount = "0.01";
  }
  return { snapshot: doc, status: "ACTIVE" };
}
const catalogOf = (g) => ({ c0Generation: g });
const catalog = catalogOf(generation());
const quoteCatalog = catalogOf(generation(true));
const priced = (g, key, axes = {}) => ({ public_item_key: key, variant_axes: axes, windows: g.snapshot.families.flatMap((f) => f.items).find((i) => i.public_item_key === key).public_sell_price_windows });
/** Un article avec un état : aucune fenêtre (le contrat le garantit), l'état posé seulement s'il n'est pas nul (lib/site-catalog/catalog.ts). */
const stated = (key, state, axes = {}) => ({ public_item_key: key, variant_axes: axes, windows: [], commercial_state: state });
const expired = (key, axes = {}) => ({ public_item_key: key, variant_axes: axes, windows: [] });
const fam = (slug, items, axes = []) => ({ name: slug, slug, axes, items });

test("famille : le prix « à partir de » est le plus bas des articles VENDABLES ; un article avec un état ne compte pas", () => {
  const g = catalog.c0Generation;
  const p = familyPrice(catalog, fam("mixte-etats", [stated("PI-S1", "on_request"), priced(g, PRODUCT), stated("PI-S2", "unavailable")]), NOW);
  assert.equal(p.amount, "10.00");
  assert.equal(familyPrice(catalog, fam("sans-vendable", [stated("PI-S1", "on_request"), stated("PI-S2", "unavailable")]), NOW), null);
});

test("famille sans article vendable : « Prix sur demande », puis « Sur devis » (rq-), puis « Temporairement indisponible », puis « Prix non disponible »", () => {
  const q = quoteCatalog.c0Generation;
  const cases = [
    [catalog, [stated("PI-S2", "unavailable"), stated("PI-S1", "on_request")], "ON_REQUEST"],
    [quoteCatalog, [priced(q, PRODUCT), stated("PI-S1", "on_request")], "ON_REQUEST"],
    [quoteCatalog, [stated("PI-S2", "unavailable"), priced(q, PRODUCT)], "QUOTE_ONLY"],
    [catalog, [stated("PI-S2", "unavailable"), expired("PI-E1")], "TEMP_UNAVAILABLE"],
    [catalog, [expired("PI-E1")], "UNAVAILABLE"],
  ];
  for (const [c, items, reason] of cases) {
    const f = fam("f", items);
    assert.equal(familyPrice(c, f, NOW), null, reason);
    assert.equal(familyUnpriced(c, f, NOW), reason, items.map((i) => i.commercial_state ?? i.public_item_key).join(" + "));
  }
});

test("famille mixte : seul le produit principal compte — produit « sur demande », accessoire chiffré : « Prix sur demande », jamais le prix de l'accessoire", () => {
  const g = catalog.c0Generation;
  const f = fam("mixte", [priced(g, OTHER, { type: "Accessoire" }), stated("PI-S1", "on_request", { type: "Produit" })], TYPE);
  assert.equal(familyPrice(catalog, f, NOW), null);
  assert.equal(familyUnpriced(catalog, f, NOW), "ON_REQUEST");
});

test("filtre et tri par prix : une famille sans article vendable n'est jamais trouvée par un filtre de prix ; le tri la met en dernier", () => {
  const g = catalog.c0Generation;
  const onRequest = fam("sur-demande", [stated("PI-S1", "on_request")]);
  const unavailable = fam("indisponible", [stated("PI-S2", "unavailable")]);
  const sold = fam("vendu", [priced(g, PRODUCT)]);
  const priceOf = (f) => familyPrice(catalog, f, NOW);
  const all = [onRequest, unavailable, sold];
  assert.deepEqual(listFamilies(all, parseListingQuery({ prix_min: "0", prix_max: "100000" }), priceOf).rows.map((r) => r.family.slug), ["vendu"]);
  for (const tri of ["prix-croissant", "prix-decroissant"]) {
    const rows = listFamilies(all, parseListingQuery({ tri }), priceOf).rows.map((r) => r.family.slug);
    assert.equal(rows[0], "vendu", tri);
    assert.deepEqual(rows.slice(1).sort(), ["indisponible", "sur-demande"], tri);
  }
});

test("libellés : une seule source — les deux états viennent de l'aide, « Sur devis » et « Prix non disponible » de unpricedLabel", () => {
  const { unpricedReasonLabel } = load("lib/site-catalog/unpriced-label.ts");
  const { unpricedLabel } = load("components/site/format.ts");
  assert.equal(unpricedReasonLabel("ON_REQUEST"), ON_REQUEST);
  assert.equal(unpricedReasonLabel("TEMP_UNAVAILABLE"), UNAVAILABLE);
  assert.equal(unpricedReasonLabel("QUOTE_ONLY"), unpricedLabel(["QUOTE_ONLY"]));
  assert.equal(unpricedReasonLabel("UNAVAILABLE"), unpricedLabel([]));
});

// --- Lecture de la fiche, des favoris et du comparateur (family-lookup) -------------------------------------------------------------------------

test("article de la fiche, du studio et du comparateur : l'état passe tel quel ; absent quand il est nul", () => {
  const { buyBoxItem, lookUp } = load("lib/site-catalog/family-lookup.ts");
  const family = { slug: "f", name: "F", image_main_sha256: "", axes: [], items: [] };
  const item = (key, state) => ({ public_item_key: key, variant_axes: {}, public_media_refs: [], ...(state ? { commercial_state: state } : {}) });
  const p = { rowsOf: () => [], drawnOf: () => ({}) };
  assert.equal(buyBoxItem(family, item("PI-S1", "on_request"), p).commercial_state, "on_request");
  assert.equal(buyBoxItem(family, item("PI-S2", "unavailable"), p).commercial_state, "unavailable");
  assert.equal("commercial_state" in buyBoxItem(family, item("PI-P1"), p), false);
  // Favoris et sélection : le texte de prix reçoit la famille, pour en dire la raison (même règle que la carte).
  const f = { ...family, slug: "s", items: [{ public_item_key: "PI-S1", variant_axes: {}, windows: [], commercial_state: "on_request" }] };
  const { found } = lookUp(["s"], (slug) => (slug === "s" ? f : null), () => null, (_p, fam) => `raison:${fam.slug}`, () => null);
  assert.equal(found[0].priceText, "raison:s");
});

// --- Fiche : mention par variante, pas de panier, devis, prix masqué -----------------------------------------------------------------------------

const row = (tier, amount = "12.00") => ({ tier_quantity: tier, quantity_min: tier, selected: true, error_codes: [], rate_id: `r${tier}`, unit_amount: amount, currency: "EUR", tax_basis_or_status: "HT" });
const common = (react) => ({
  react,
  "next/link": "a",
  "next/navigation": { useRouter: () => ({ push() {} }) },
  "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, useCart: () => ({ add() {}, lines: [] }) },
  "@/components/site/media-image": { MediaImage: () => null },
  "@/components/site/api": { previewCart() { assert.fail("Pas de requête réseau dans ce test"); } },
});

function buyBox(items, schema = [{ axis: "coloris", label: "Coloris", values: items.map((i) => i.variant_axes.coloris) }]) {
  const h = hooks();
  const PriceGrid = () => null;
  const VariantSelector = () => null;
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", {
    ...common(h.react),
    "@/components/product/price-grid": { PriceGrid },
    "@/components/product/variant-selector": { VariantSelector },
    "@/components/product/accessory-picker": { AccessoryPicker: () => null, firstTierPrice: () => null },
  });
  const props = { familyName: "Chaise inventée", familySlug: "chaise-inventee", schema, items };
  let tree;
  const render = () => { h.reset(); tree = FamilyBuyBox(props); return tree; };
  render();
  return {
    render, tree: () => tree,
    select(key) { nodes(tree, (n) => n.type === VariantSelector)[0].props.onSelect(key); return render(); },
    grid: () => nodes(tree, (n) => n.type === PriceGrid),
    addButton: () => nodes(tree, (n) => n.type === "button" && /product-add-to-cart/.test(n.props.className ?? ""))[0],
    quoteButton: () => byTestId(tree, "quote-from-family")[0],
  };
}
const variant = (key, coloris, rows, state) => ({
  public_item_key: key, variant_axes: { coloris }, axes: [{ label: "Coloris", value: coloris }], image_sha256: null, rows, ...(state ? { commercial_state: state } : {}),
});

test("fiche, variante « sur demande » : la mention à la place du prix, ni grille ni « Prix pour N », pas de bouton panier, « Demander un devis » principal", () => {
  for (const [state, label] of [["on_request", ON_REQUEST], ["unavailable", UNAVAILABLE]]) {
    const b = buyBox([variant("PI-S1", "rouge", [], state), variant("PI-P1", "bleu", [row(1)])]);
    const tree = b.tree();
    assert.equal(text(byTestId(tree, "commercial-state")[0]), label, state);
    assert.equal(byTestId(tree, "product-price").length, 0, "prix masqué");
    assert.equal(byTestId(tree, "product-price-quote").length, 0, "pas de « Prix sur devis » en plus de la mention");
    assert.equal(b.grid().length, 0, "pas de grille de prix");
    assert.doesNotMatch(text(byTestId(tree, "qty-price")[0]), /vérification|€/, "aucun prix demandé ni écrit pour cet article");
    assert.equal(b.addButton(), undefined, "pas de bouton panier");
    assert.equal(byTestId(tree, "add-bar").length, 0);
    assert.equal(b.quoteButton().props.disabled, false, "le devis reste possible");
    assert.match(b.quoteButton().props.className, /bg-\[color:var\(--color-brand/, "le devis est l'action principale");
  }
});

test("fiche : la mention suit la variante — une variante vendable rend le prix et le bouton panier", () => {
  const b = buyBox([variant("PI-S1", "rouge", [], "on_request"), variant("PI-P1", "bleu", [row(1), row(10, "10.00")])]);
  const tree = b.select("PI-P1");
  assert.equal(byTestId(tree, "commercial-state").length, 0);
  assert.ok(b.addButton(), "bouton panier de retour");
  assert.equal(b.grid().length, 1, "grille de prix de retour");
  const back = b.select("PI-S1");
  assert.equal(text(byTestId(back, "commercial-state")[0]), ON_REQUEST);
});

// --- Accessoires : case grisée, mention à la place du prix (Q4) ----------------------------------------------------------------------------------

test("tableau des accessoires : un accessoire avec un état a sa case grisée et la mention à la place du prix, sans total", () => {
  const h = hooks();
  const { AccessoryPicker } = load("components/product/accessory-picker.tsx", common(h.react));
  const props = {
    accessories: [
      { key: "PI-A1", name: "Housse inventée", image_sha256: null, rows: [], state: "on_request" },
      { key: "PI-A2", name: "Coussin inventé", image_sha256: null, rows: [], state: "unavailable" },
      { key: "PI-A3", name: "Patin inventé", image_sha256: null, rows: [row(1, "2.00")] },
    ],
    picked: {}, onPick() {}, onQuantity() {}, lineOf: () => null, minimumOf: () => 1,
  };
  h.reset();
  const tree = AccessoryPicker(props);
  const rowOf = (key) => nodes(tree, (n) => n.props?.["data-testid"] === "accessory-row" && n.props["data-key"] === key)[0];
  const box = (key) => nodes(rowOf(key), (n) => n.type === "input" && n.props.type === "checkbox")[0];
  assert.equal(box("PI-A1").props.disabled, true);
  assert.equal(box("PI-A2").props.disabled, true);
  assert.notEqual(box("PI-A3").props.disabled, true, "un accessoire vendable reste cochable");
  assert.equal(text(byTestId(rowOf("PI-A1"), "accessory-price")[0]), ON_REQUEST);
  assert.equal(text(byTestId(rowOf("PI-A2"), "accessory-price")[0]), UNAVAILABLE);
  assert.doesNotMatch(text(byTestId(rowOf("PI-A1"), "accessory-total")[0]), /€/);
});

// --- Cartes : la mention seule (Q2) ------------------------------------------------------------------------------------------------------------

test("carte du catalogue et de l'accueil : la mention seule en texte principal, petite ligne vide ; les anciennes raisons inchangées", () => {
  const { CardPrice } = load("components/catalog/catalog-card.tsx", { "next/link": "a", "@/components/site/media-image": { MediaImage: () => null } });
  for (const [reason, label] of [["ON_REQUEST", ON_REQUEST], ["TEMP_UNAVAILABLE", UNAVAILABLE]]) {
    const tree = CardPrice({ from: null, unpriced: reason });
    assert.equal(text(nodes(tree, (n) => n.props?.className === "cx-text")[0]), label, reason);
    assert.equal(text(nodes(tree, (n) => n.props?.className === "cx-pre")[0]), "", reason);
  }
  assert.equal(text(nodes(CardPrice({ from: null, unpriced: "QUOTE_ONLY" }), (n) => n.props?.className === "cx-text")[0]), "Sur devis");
  assert.equal(text(nodes(CardPrice({ from: null, unpriced: "UNAVAILABLE" }), (n) => n.props?.className === "cx-text")[0]), "Prix non disponible");
});

test("carte d'une famille (produits similaires, sections de contenu) : la raison donne le libellé ; sans raison, « Sur devis » comme avant", () => {
  const { FamilyCard } = load("components/home/family-card.tsx", {
    "next/link": "a", "@/components/site/media-image": { MediaImage: () => null },
    "@/components/site/list-buttons": { CompareButton: () => null, WishlistButton: () => null },
  });
  const data = { slug: "f", name: "F", description: "", imageSha: null };
  const price = (props) => text(byTestId(FamilyCard({ data, from: null, ...props }), "family-price")[0]);
  assert.equal(price({ unpriced: "ON_REQUEST" }), ON_REQUEST);
  assert.equal(price({ unpriced: "TEMP_UNAVAILABLE" }), UNAVAILABLE);
  assert.equal(price({}), "Sur devis");
});

// --- Comparateur : la colonne d'une configuration « sur demande » dit la mention (Q3) ------------------------------------------------------------

test("comparateur : la colonne d'un article avec un état dit la mention, jamais « Vérification… » ni un prix", () => {
  const values = [], setters = [];
  let cursor = 0;
  const react = { ...React, useEffect() {}, useRef: (current) => ({ current }), useState(initial) {
    const index = cursor++;
    if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
    setters[index] = (next) => { values[index] = typeof next === "function" ? next(values[index]) : next; };
    return [values[index], setters[index]];
  } };
  const families = [{
    slug: "banc", name: "Banc inventé", image_sha256: null, opening_key: "PI-S1", delivery_delay: null,
    schema: [{ axis: "longueur", label: "Longueur", values: ["150", "200"] }],
    items: [
      { public_item_key: "PI-S1", variant_axes: { longueur: "150" }, axes: [{ label: "Longueur", value: "150" }], image_sha256: null, own_image_sha256: null, rows: [], commercial_state: "on_request" },
      { public_item_key: "PI-S2", variant_axes: { longueur: "200" }, axes: [{ label: "Longueur", value: "200" }], image_sha256: null, own_image_sha256: null, rows: [], commercial_state: "unavailable" },
    ],
  }];
  const slots = [{ id: "banc", slug: "banc" }, { id: "banc~1", slug: "banc" }];
  const configs = { banc: { key: "PI-S1", qty: "1" }, "banc~1": { key: "PI-S2", qty: "1" } };
  const { CompareView } = load("components/site/selection-views.tsx", {
    react, "next/link": "a",
    "@/components/site/media-image": { MediaImage: () => null },
    "@/components/site/list-buttons": { CompareButton: () => null, WishlistButton: () => null },
    "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, CART_ADDED_EVENT: "e", useCart: () => ({ add() {} }) },
    "@/components/site/api": { previewCart() { assert.fail("aucune requête : les effets ne tournent pas dans ce test"); } },
    "@/components/site/use-families": { useFamilies: () => ({ status: "loading" }), useFamilyItems: () => ({ status: "ready", families, missing: [] }) },
    "@/components/site/local-list": {
      KEYS: { compare: "c", wishlist: "w", recent: "r" }, LIMITS: { c: 4, w: 50, r: 12 },
      useLocalList: () => ["banc"], useCompareSlots: () => slots, useCompareConfigs: () => configs,
      setCompareConfig() {}, copyCompareSlot() {}, removeCompareSlot() {}, removeFromList() {}, clearList() {}, rememberRecent() {},
    },
  });
  cursor = 0;
  const tree = expand(CompareView());
  const col = (id) => nodes(tree, (n) => n.props?.["data-testid"] === "compare-col" && n.props["data-slot"] === id)[0];
  assert.equal(text(byTestId(col("banc"), "compare-price")[0]), ON_REQUEST);
  assert.equal(text(byTestId(col("banc~1"), "compare-price")[0]), UNAVAILABLE);
});
