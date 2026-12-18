// Carte E du catalogue V5 (spec 01 UX-C05 §5.4) : ce que la carte écrit, à partir des seules données servies. Aucun serveur ; prix tirés de la fixture C0
// F_SELL_WINDOWS (snapshot_s7), dont les deux Items reçoivent en mémoire l'axe « type » (Produit / Accessoire).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const stubs = {
  "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
  "@/components/site/media-image": { MediaImage: ({ sha256 }) => React.createElement("img", { "data-sha": sha256 ?? "aucune" }) },
  "@/components/site/list-buttons": {
    WishlistButton: ({ name }) => React.createElement("button", { "aria-pressed": false }, `Ma sélection : ${name}`),
    CompareButton: ({ name }) => React.createElement("button", { "aria-pressed": false }, `Comparer : ${name}`),
  },
};
function load(file) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
    const localRequire = (name) => {
      if (name in stubs) return stubs[name];
      if (name.endsWith(".css")) return {};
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
const { CatalogCard, CardPrice, catalogCardData } = load("components/catalog/catalog-card.tsx");
const { familyPrice } = load("lib/site-catalog/listing-price.ts");

const NOW = "2026-10-20T09:00:00Z";
const PRODUCT = "PI-000000CHJ";
const ACCESSORY = "PI-000000CJS";
function generation(edit = () => {}) {
  const doc = JSON.parse(fs.readFileSync(path.join(root, "c0/fixtures/documents/F_SELL_WINDOWS/snapshot_s7.json"), "utf8"));
  for (const f of doc.families) for (const i of f.items) {
    if (i.public_item_key === PRODUCT) i.variant_axes = { type: "Produit", coloris: "Vert" };
    if (i.public_item_key === ACCESSORY) i.variant_axes = { type: "Accessoire", coloris: "rv-none", accessoire: "Fixation" };
    edit(i);
  }
  return { snapshot: doc, status: "ACTIVE" };
}
const itemOf = (g, key) => {
  const raw = g.snapshot.families.flatMap((f) => f.items).find((i) => i.public_item_key === key);
  return { public_item_key: key, variant_axes: raw.variant_axes, windows: raw.public_sell_price_windows, characteristics: [{ label: "Matière", value: "Acier galvanisé" }] };
};
const AXES = [{ axis_key: "type", label: "Type" }, { axis_key: "coloris", label: "Coloris" }, { axis_key: "accessoire", label: "Accessoire" }];
const nav = { anchor: (k) => k, node: (k) => (k === "bancs" ? { name: "Bancs" } : null) };
function card(g, keys, extra = {}) {
  const family = { slug: "banc", name: "Banc Rivage", primary_category_key: "bancs", image_main_sha256: "", axes: AXES, items: keys.map((k) => itemOf(g, k)), characteristics: [{ label: "Matière", value: "Acier galvanisé" }], ...extra };
  const catalog = { c0Generation: g };
  return catalogCardData(family, { catalog, nav, now: NOW, novelties: new Set(), price: familyPrice(catalog, family, NOW) });
}
const html = (data) => renderToStaticMarkup(React.createElement(CatalogCard, { card: data }));

test("famille mixte : prix, seuil et modèles du produit ; accessoires comptés à part ; matière publique du produit (décision a-f055f9)", () => {
  const data = card(generation(), [ACCESSORY, PRODUCT]);
  assert.equal(data.models, 1, "l'accessoire n'est pas un modèle du produit");
  assert.equal(data.spec, "Acier galvanisé · Coloris · 1 accessoire", "matière, axes du produit (ni Type ni Accessoire), puis le nombre réel d'accessoires (01 §5.4)");
  assert.equal(data.material, "Acier galvanisé");
  assert.equal(data.category, "Bancs");
  const out = html(data);
  assert.match(out, /10,00\s€/);
  assert.doesNotMatch(out, /5,25/, "jamais le prix de l'accessoire");
  assert.match(out, />Dès 20 unités</);
  assert.match(out, /Acier galvanisé · Coloris/, "décision de l'Owner a-f055f9 : la matière publique est affichée (01 §5.4)");
  assert.doesNotMatch(out, /PRO-INTENS/, "gamme propre seulement si own_range est publié vrai");
  assert.match(html({ ...data, ownRange: true }), /PRO-INTENS®/);
  assert.match(out, /href="\/famille\/banc"/);
});

test("Q18-053 : le palier nomme ce qu'il compte, à la forme de la fiche — unités, ou nombre × conditionnement publié", () => {
  const detail = (from) => /data-testid="family-price-detail">([^<]*)</.exec(renderToStaticMarkup(React.createElement(CardPrice, { from: { amount: "10.00", basis: "HT", ...from }, unpriced: null })))[1];
  assert.equal(detail({ threshold: 22 }), "Dès 22 unités");
  assert.equal(detail({ threshold: 3, pack: "Lot de 10" }), "Dès 3 × Lot de 10", "jamais « conditionnements », jamais converti en unités, le conditionnement dit une fois");
  assert.equal(detail({ threshold: 3, pack: "Lot de 10", minimum: 3 }), "Dès 3 × Lot de 10 · Min. 3 × Lot de 10");
  assert.equal(detail({ pack: "Lot de 10" }), "Lot de 10", "sans palier, le conditionnement reste dit");
  assert.equal(detail({ threshold: 22, minimum: 10 }), "Dès 22 unités · Min. 10 unités");
  assert.equal(detail({ minimum: 3, pack: "Lot de 10" }), "Min. 3 × Lot de 10", "le minimum nomme aussi ce qu'il compte ; le conditionnement n'est pas répété seul");
  assert.equal(detail({ minimum: 10 }), "Min. 10 unités");
  assert.equal(detail({ threshold: 1000, minimum: 1000 }).replace(/\s/g, " "), "Dès 1 000 unités · Min. 1 000 unités");
});

test("base fiscale : « HT » seulement quand la ligne retenue le déclare, jamais écrite en dur (B07)", () => {
  const declared = renderToStaticMarkup(React.createElement(CardPrice, { from: { amount: "10.00", basis: "HT" }, unpriced: null }));
  assert.match(declared, /<small>HT<\/small>/);
  for (const basis of [null, "UNQUALIFIED", "TTC_NON_PRECISE"]) {
    const out = renderToStaticMarkup(React.createElement(CardPrice, { from: { amount: "10.00", basis }, unpriced: null }));
    assert.doesNotMatch(out, /HT|TTC/, String(basis));
  }
});

test("sans prix : « Sur devis » si publié sur devis, « Prix non disponible » si aucun prix en cours ; jamais un montant", () => {
  const quote = card(generation((i) => { if (i.public_item_key === PRODUCT) for (const w of i.public_sell_price_windows) { w.rate_id = `rq-${w.rate_id}`; w.unit_amount = "0.01"; } }), [ACCESSORY, PRODUCT]);
  assert.equal(quote.from, null);
  assert.equal(quote.unpriced, "QUOTE_ONLY");
  const q = html(quote);
  assert.match(q, /Sur devis/);
  assert.doesNotMatch(q, /€|0,01/);
  const later = card(generation((i) => { if (i.public_item_key === PRODUCT) for (const w of i.public_sell_price_windows) { w.valid_from_utc = "2030-01-01T00:00:00Z"; w.valid_until_utc = null; } }), [PRODUCT]);
  assert.equal(later.unpriced, "UNAVAILABLE");
  const l = html(later);
  assert.match(l, /Prix non disponible/);
  assert.doesNotMatch(l, /Sur devis|€/);
});

test("badges : « Offre sur certains modèles » pour une promotion en cours, sinon « Nouveau » pour une nouveauté, sinon rien", () => {
  const g = generation();
  assert.equal(card(g, [PRODUCT]).badge, null);
  const family = { slug: "banc", name: "Banc", primary_category_key: "bancs", image_main_sha256: "", axes: AXES, items: [itemOf(g, PRODUCT)] };
  const novel = catalogCardData(family, { catalog: { c0Generation: g }, nav, now: NOW, novelties: new Set(["banc"]), price: null });
  assert.equal(novel.badge, "new");
  assert.match(html(novel), /Nouveau/);
  assert.match(html({ ...novel, badge: "promo" }), /Offre sur certains modèles/);
  assert.doesNotMatch(html({ ...novel, badge: null }), /Nouveau|Offre/);
});

test("les gestes sélection / comparer sont hors des liens vers la fiche (un clic sur eux n'ouvre pas la fiche)", () => {
  const out = html(card(generation(), [PRODUCT]));
  for (const link of out.match(/<a [^>]*>.*?<\/a>/g) ?? []) assert.doesNotMatch(link, /<button/, link);
  assert.match(out, /data-testid="card-actions"/);
});

test("sélection et comparaison : la variante ronde partagée (cible de 44 px), sans contournement CSS des boutons", () => {
  for (const file of ["components/catalog/catalog-card.tsx", "components/catalog/catalog-index.tsx"]) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    assert.match(source, /<WishlistButton [^>]*variant="icon" \/>/, file);
    assert.match(source, /<CompareButton [^>]*variant="icon" \/>/, file);
  }
  const css = fs.readFileSync(path.join(root, "components/catalog/catalog.css"), "utf8");
  assert.doesNotMatch(css, /\.cx-fav button|\.cx-mini-actions button/, "le dessin des boutons appartient à list-buttons");
});

test("matière (décision a-f055f9, 01 §5.4/§5.6) : celle du produit et de ses modèles, jamais d'un accessoire ni d'un libellé réservé ou interne", () => {
  const g = generation();
  const reserved = [{ label: "Pastille", value: "RAL 9005" }, { label: "Teinte", value: "RAL 7016" }, { label: "Reflet", value: "brillant" }, { label: "Filtre : Matière", value: "Bois" }];
  const strip = (i) => ({ ...i, characteristics: [] });
  const none = card(g, [PRODUCT], { characteristics: reserved, items: [strip(itemOf(g, PRODUCT))] });
  assert.equal(none.material, "", "aucune Matière publiée : rien d'écrit");
  assert.doesNotMatch(html(none), /RAL|brillant|Bois|Pastille|Teinte|Reflet|Filtre/, "aucun libellé réservé ni valeur interne rendus");
  const accessoryOnly = card(g, [ACCESSORY, PRODUCT], { characteristics: [], items: [{ ...itemOf(g, ACCESSORY), characteristics: [{ label: "Matière", value: "Inox" }] }, strip(itemOf(g, PRODUCT))] });
  assert.equal(accessoryOnly.material, "", "la matière d'un accessoire n'est pas celle du produit");
  const many = card(g, [PRODUCT], { characteristics: [{ label: "Matière", value: "Bois" }, { label: "Matière", value: "Acier" }, { label: "Matière", value: " " }] });
  assert.equal(many.material, "3 matières", "trois valeurs ou plus (famille et modèles, sans valeur vide) : leur nombre");
  const two = card(g, [PRODUCT], { characteristics: [{ label: "Matière", value: "Bois" }] });
  assert.equal(two.material, "Bois / Acier galvanisé", "deux valeurs : écrites, dans l'ordre de lecture de la facette");
});
