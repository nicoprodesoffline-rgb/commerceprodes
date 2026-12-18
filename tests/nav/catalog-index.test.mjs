// Index G et barre d'outils du catalogue V5 (spec 01 UX-C05 §5.3 et §5.6) : vue dans l'adresse, tris « Nom (Z → A) » et « Dernières publications »,
// une ligne par famille. Fonctions pures et rendu serveur, sans base ni navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { listFamilies, parseListingQuery, SORTS } from "../../lib/site-catalog/listing.ts";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const stubs = {
  "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
  "@/components/site/media-image": { MediaImage: () => React.createElement("img") },
  "@/components/site/list-buttons": { WishlistButton: () => React.createElement("button", null, "sel"), CompareButton: () => React.createElement("button", null, "cmp") },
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
const { CatalogIndex } = load("components/catalog/catalog-index.tsx");
const { viewHref, CatStrip } = load("components/catalog/listing-layout.tsx");

const fam = (slug, name, date) => ({ slug, name, items: [], ...(date ? { first_published_at_utc: date } : {}) });
const FAMILIES = [fam("a", "Banc", "2026-10-01T00:00:00Z"), fam("b", "Armoire"), fam("c", "Table", "2026-12-01T00:00:00Z"), fam("d", "Chaise", "2026-11-01T00:00:00Z")];
const order = (sp) => listFamilies(FAMILIES, parseListingQuery(sp), () => null).rows.map((r) => r.family.slug);

test("vue : galerie par défaut, liste seulement pour vue=liste ; une autre valeur retombe sur la galerie", () => {
  assert.equal(parseListingQuery({}).view, "galerie");
  assert.equal(parseListingQuery({ vue: "liste" }).view, "liste");
  assert.equal(parseListingQuery({ vue: "tableau" }).view, "galerie");
  // La vue ne change ni le contenu ni l'ordre.
  assert.deepEqual(order({ vue: "liste" }), order({}));
});

test("tris de la V5 : Nom (Z → A) ; Dernières publications sur first_published_at_utc, les familles sans date à la fin dans l'ordre reçu", () => {
  assert.deepEqual(SORTS.map(([k]) => k), ["pertinence", "prix-croissant", "prix-decroissant", "nom", "nom-inverse", "recent"]);
  assert.deepEqual(order({ tri: "nom-inverse" }), ["c", "d", "a", "b"]);
  assert.deepEqual(order({ tri: "recent" }), ["c", "d", "a", "b"]);
  assert.deepEqual(listFamilies([fam("x", "X"), fam("y", "Y")], parseListingQuery({ tri: "recent" }), () => null).rows.map((r) => r.family.slug), ["x", "y"], "aucune date : ordre reçu");
});

test("bascule de vue : tous les paramètres sont gardés (recherche, filtres répétés, tri, page), seul vue change", () => {
  const sp = { q: "banc", coloris: ["Noir", "Rouge/Blanc"], tri: "nom", page: "2", vue: "liste" };
  assert.equal(viewHref("/recherche", sp, "galerie"), "/recherche?q=banc&coloris=Noir&coloris=Rouge%2FBlanc&tri=nom&page=2");
  assert.equal(viewHref("/recherche", { q: "banc" }, "liste"), "/recherche?q=banc&vue=liste");
  assert.equal(viewHref("/categorie/bancs", {}, "galerie"), "/categorie/bancs");
});

test("index G : une ligne par famille, matière, configuration et prix du produit, « Choisir le modèle » vers la fiche (décision a-f055f9)", () => {
  const card = { slug: "banc", name: "Banc Rivage", imageSha: null, category: "Bancs", ownRange: false, spec: "Acier galvanisé · Coloris · 1 accessoire", material: "Acier galvanisé", configuration: "Coloris", models: 3, badge: "promo", from: { amount: "10.00", basis: "HT", threshold: 20 }, unpriced: null };
  const out = renderToStaticMarkup(React.createElement(CatalogIndex, { cards: [card, { ...card, slug: "table", name: "Table", configuration: "", badge: null, from: null, unpriced: "QUOTE_ONLY" }], label: "Familles" }));
  assert.equal((out.match(/data-testid="family-card"/g) ?? []).length, 2);
  assert.match(out, /Bancs · 3 modèles/);
  assert.match(out, /10,00\s€/);
  assert.match(out, />dès 20 unités</);
  assert.match(out, /Offre sur certains modèles/);
  assert.match(out, /href="\/famille\/banc"[^>]*>Choisir le modèle/);
  assert.match(out, /Sur devis/);
  assert.match(out, />—</, "configuration absente : un tiret, jamais une case vide");
  assert.match(out, /<span class="cx-material">Matière<\/span>/, "01 §5.6 : colonne Matière");
  assert.match(out, /data-testid="index-material">Acier galvanisé</);
});

test("barre des univers : une seule rangée ; les sous-catégories de la rubrique suivent l'univers courant (affichées sur mobile seulement)", () => {
  const out = renderToStaticMarkup(React.createElement(CatStrip, { roots: [{ key: "mobilier", name: "Mobilier" }, { key: "signaletique", name: "Signalétique" }], current: "mobilier", subcategories: [{ key: "chaises", name: "Chaises" }] }));
  const links = [...out.matchAll(/<a [^>]*>([^<]+)<\/a>/g)].map((m) => m[1]);
  assert.deepEqual(links, ["Tous les produits", "Mobilier", "Chaises", "Signalétique"]);
  assert.match(out, /href="\/categorie\/mobilier" aria-current="true"/);
  assert.match(out, /href="\/categorie\/chaises" class="cx-strip-sub" data-testid="subcategory-pill"/);
  const css = fs.readFileSync(path.join(root, "components/catalog/catalog.css"), "utf8");
  assert.match(css, /\.cx-catstrip a\.cx-strip-sub \{ display: none; \}/, "masquées sur ordinateur (la grille des sous-catégories y est)");
  assert.match(css, /@media \(max-width: 760px\) \{[^}]*\}[\s\S]*?\.cx-catstrip a\.cx-strip-sub \{ display: flex; \}\n  \.category-children \{ display: none; \}/, "sur mobile : dans la barre, et la grille masquée");
});

test("index G, 01 §5.6 : la colonne « Configuration » n'est masquée à aucune largeur (seules les colonnes secondaires se replient)", () => {
  const css = fs.readFileSync(path.join(root, "components/catalog/catalog.css"), "utf8");
  assert.doesNotMatch(css, /cx-indexrow > :nth-child\(3\)[^{]*\{ display: none/);
  assert.doesNotMatch(css, /\.cx-axismeta \{ display: none/);
  assert.match(css, /\.cx-indexrow \.cx-axismeta \{ grid-column: 2 \/ 4;/, "sur mobile, sous le nom");
});

test("barre des univers : aucun lien faussement courant ; « Tous les produits » ne l'est que sur la liste de tout le catalogue (contrôle SOURCES O)", () => {
  const roots = [{ key: "mobilier", name: "Mobilier" }];
  const none = renderToStaticMarkup(React.createElement(CatStrip, { roots, current: null }));
  assert.doesNotMatch(none, /aria-current/, "collections : ni « Tous les produits » ni un univers");
  assert.match(renderToStaticMarkup(React.createElement(CatStrip, { roots, current: "tous" })), /href="\/recherche" aria-current="page">Tous les produits/);
  for (const file of ["app/promotions/page.tsx", "components/catalog/collection-listing.tsx"]) assert.match(fs.readFileSync(path.join(root, file), "utf8"), /<CatStrip .*current=\{null\}/, file);
  assert.match(fs.readFileSync(path.join(root, "app/recherche/page.tsx"), "utf8"), /<CatStrip .*current="tous"/);
});
