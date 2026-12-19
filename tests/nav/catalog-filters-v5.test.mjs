// Filtres latéraux du catalogue V5 (spec 01 UX-C05 §5.2) : réinitialiser garde le contexte (recherche, vue), la base fiscale n'est écrite que si le
// catalogue la déclare (B07), le prix vient avant les groupes, « Appliquer » envoie le formulaire. Rendu serveur, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { filterGroups } from "../../lib/site-catalog/filters.ts";
import { parseListingQuery } from "../../lib/site-catalog/listing.ts";
import * as swatch from "../../lib/site-catalog/color-swatch.ts";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function load(file) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
    const localRequire = (name) => {
      if (name === "next/link") return ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children);
      if (name === "@/lib/site-catalog/color-swatch") return swatch; // ses JSON s'importent en module ES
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
const { ListingControls } = load("components/catalog/listing-controls.tsx");
const fam = (coloris, type) => ({ characteristics: [{ label: "Pastille", value: coloris }, { label: "Type", value: type }], items: [] });
const groups = filterGroups([fam("Noir", "Banc"), fam("Rouge", "Banc"), fam("Noir", "Table"), fam("Vert", "Table"), fam("Rouge", "Chaise")]);
const render = (props) => renderToStaticMarkup(React.createElement(ListingControls, { formId: "f", action: "/recherche", ...props }));

test("réinitialiser : retire filtres, prix et tri, garde la recherche et la vue", () => {
  const html = render({ query: parseListingQuery({ q: "banc", prix_min: "10", tri: "nom", vue: "liste" }), hidden: { q: "banc", vue: "liste" }, filters: groups, choice: { coloris: ["Noir"] } });
  assert.match(html, /href="\/recherche\?q=banc&amp;vue=liste"[^>]*data-testid="filters-reset"/);
  assert.match(html, /<input type="hidden" name="q" value="banc"\/>/);
  assert.match(html, /<input type="hidden" name="vue" value="liste"\/>/);
  assert.match(html, /Prix ≥ 10,00\s€/);
  assert.match(html, /<button type="submit"[^>]*>Appliquer<\/button>/);
  assert.ok(html.indexOf('name="prix_min"') < html.indexOf('data-filter="coloris"'), "le prix vient avant les groupes");
  assert.doesNotMatch(html, /name="page"/, "appliquer revient à la première page");
});

test("base fiscale du prix : « (HT) » seulement si le catalogue servi la déclare", () => {
  const query = parseListingQuery({});
  assert.match(render({ query, basis: "HT" }), /<legend>Prix à partir de \(HT\)<\/legend>/);
  for (const basis of ["NOT_DECLARED", undefined]) assert.match(render({ query, basis }), /<legend>Prix à partir de<\/legend>/);
});

test("un prix refusé est dit, et la saisie reste dans le champ", () => {
  const html = render({ query: parseListingQuery({ prix_min: "douze" }) });
  assert.match(html, /Prix minimum ignoré : ce n&#x27;est pas un montant\./);
  assert.match(html, /name="prix_min"[^>]*value="douze"/);
});

test("panneau de filtres (écart des captures P2-3) : `cx-live-filters` est le panneau lui-même, comme la V5, aux largeurs et marges de la V5", () => {
  const { FilterLayout } = load("components/catalog/listing-layout.tsx");
  const html = renderToStaticMarkup(React.createElement(FilterLayout, { filters: React.createElement(ListingControls, { formId: "f", action: "/recherche", query: parseListingQuery({}), filters: groups, choice: {} }), toolbar: "outils" }, "résultats"));
  // V5 (consolidation.js) : <div class="cx-filter-layout"><aside class="sx-filters cx-live-filters"><form …> ; aucun bloc intérieur plus étroit que la colonne.
  assert.match(html, /^<div class="cx-filter-layout"><aside class="sx-filters cx-live-filters" aria-label="Filtres"><div data-testid="listing-controls"><form /);
  assert.equal((html.match(/cx-live-filters/g) ?? []).length, 1, "une seule boîte de filtres");
  const css = fs.readFileSync(path.join(root, "components/catalog/catalog.css"), "utf8");
  assert.match(css, /\.cx-filter-layout \{ display: grid; grid-template-columns: 198px minmax\(0, 1fr\); gap: 22px;/, "1440 : colonne de 198 px, trait et marge de 17 px compris (da/catalogue.css)");
  assert.match(css, /\.sx-filters \{ border-right: 1px solid var\(--cx-line\); padding-right: 17px; \}/);
  assert.match(css, /@media \(max-width: 760px\) \{[^]*?\.cx-filter-layout \{ grid-template-columns: 1fr; gap: 15px; \}[^]*?\.sx-filters \{ border: 1px solid var\(--cx-line\); padding: 10px 12px; \}/, "390 : pleine largeur, cadre et marge de 10/12 px (da/catalogue.css)");
});
