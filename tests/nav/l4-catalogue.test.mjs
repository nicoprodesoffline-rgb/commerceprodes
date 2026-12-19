// Lot L4 « coller à la maquette » (revue-visuelle/LOTS.md, team/QA/LECTURE_STYLES.md) : valeurs gagnantes de la maquette V5, gardes de cible intactes.
// Rendu serveur et lecture des feuilles ; la mesure à l'écran (styles.py) et U7 sont rejouées au gate sur le PC.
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
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
function load(file) {
  const module = { exports: {} };
  const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  const localRequire = (name) => (name === "next/link" ? ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children) : require(name));
  new Function("require", "module", "exports", code)(localRequire, module, module.exports);
  return module.exports;
}
const catalogCss = read("components/catalog/catalog.css");
const homeCss = read("components/home/home.css");

test("filtres : le formulaire a la marge de 12 px du #filtres de la maquette au-dessus de 760 px ; colonne de 198 px et filet gardés", () => {
  assert.match(catalogCss, /@media \(min-width: 761px\) \{\s*\.cx-live-filters form \{ padding: 12px; \}/);
  assert.match(catalogCss, /\.cx-filter-layout \{ display: grid; grid-template-columns: 198px minmax\(0, 1fr\); gap: 22px;/);
  assert.match(catalogCss, /\.sx-filters \{ border-right: 1px solid var\(--cx-line\); padding-right: 17px; \}/);
});

test("tri et vues : le tri garde la graisse 600 de select.cx-action ; la galerie est le carré quadrillé de la maquette, la liste les trois traits", () => {
  assert.match(catalogCss, /\.cx-tools select\.cx-action \{ font-weight: 600; \}/);
  assert.match(catalogCss, /\.cx-tools \.cx-action \{ min-height: 36px; padding: 8px 11px; font-size: 12px; \}/);
  assert.match(catalogCss, /\.cx-tools \.cx-action\.icon \{ padding: 7px; min-width: 36px; \}/);
  const { ViewToggle } = load("components/catalog/listing-layout.tsx");
  const html = renderToStaticMarkup(React.createElement(ViewToggle, { action: "/recherche", sp: {}, view: "galerie" }));
  assert.match(html, /aria-label="Galerie" aria-current="true"><svg[^>]*width="15"[^>]*><path d="M5 5h14v14H5zM5 9\.7h14M5 14\.3h14M9\.7 5v14M14\.3 5v14"/);
  assert.match(html, /aria-label="Vue liste"><svg[^>]*><path d="M4 6h16M4 12h16M4 18h16"/);
});

test("cartes : titre en graisse 600 et −0,032 em (#ecran h3 de la maquette) ; cœur et comparer à 4 px l'un de l'autre, 27 px sous 760 px, cibles de 44 px gardées", () => {
  assert.match(catalogCss, /\.cx-card-body h3 \{ font-size: 17px; font-weight: 600; letter-spacing: -\.032em;/);
  assert.match(catalogCss, /\.cx-fav > \* \+ \* \{ margin-left: -6px; \}/, "44 − 34 = 10 px d'air de chaque cible : −6 laisse 4 px entre les cercles");
  // Bloc « @media (max-width: 760px) » des cartes : celui qui place .cx-fav à 6 px du coin.
  const at = catalogCss.indexOf("  .cx-fav { top: -2.5px; right: -2.5px; }");
  assert.ok(at > catalogCss.lastIndexOf("@media (max-width: 760px) {", at) && catalogCss.lastIndexOf("@media (max-width: 760px) {", at) > 0, "dans un bloc ≤ 760 px");
  const small = catalogCss.slice(at, catalogCss.indexOf("\n}", at));
  assert.match(small, /\.cx-fav > \* \+ \* \{ margin-left: -14px; \}/, "44 − 27 = 17 : −14 laisse 3 px entre les cercles");
  assert.match(small, /\.cx-fav \[data-variant="icon"\] > span\[aria-hidden="true"\] \{ width: 27px; height: 27px; \}/, "le cercle visible seulement, jamais le texte des lecteurs d'écran");
  assert.doesNotMatch(catalogCss, /\.cx-fav button|\.cx-fav \[data-variant="icon"\] \{/, "la boîte du bouton (cible de 44 px) n'est jamais réduite ici");
  assert.match(read("components/site/list-buttons.tsx"), /className="group inline-grid h-\[44px\] w-\[44px\]/, "cible de 44 px intacte");
  assert.doesNotMatch(read("components/catalog/catalog-card.tsx"), /Visuel de référence/, "pas de légende inventée sur les images publiées (décision EC)");
});

test("accueil, réassurance : flèche de 34 px rouge comme l'icône (« .service > svg » de la maquette), 28 px sous 700 px", () => {
  assert.match(homeCss, /\.mag-home \.service > svg:last-child:not\(:first-child\) \{ width: 34px; height: 34px; color: var\(--h-red\); flex: none; \}/);
  assert.match(homeCss.slice(homeCss.indexOf("@media (max-width: 700px)")), /\.mag-home \.service > svg, \.mag-home \.service > svg:last-child:not\(:first-child\) \{ width: 28px; height: 28px; \}/);
});

test("rubrique (arbitrage a-8febc3 de l'Owner) : plus d'illustration de catégorie sous le titre ; le texte d'introduction reste, l'image reste à l'atlas et aux couvertures", () => {
  const page = read("app/categorie/[key]/page.tsx");
  const intro = page.slice(page.indexOf('data-testid="category-intro"'), page.indexOf("</div>", page.indexOf('data-testid="category-intro"')));
  assert.ok(intro.length > 0, "le bloc d'introduction existe toujours");
  assert.match(intro, /<p className="whitespace-pre-line \[overflow-wrap:anywhere\]">\{record\.intro_text\}<\/p>/, "le texte d'introduction publié est gardé");
  assert.doesNotMatch(page, /MediaImage|rubricImage|data-image-source/, "aucune image sous le titre de la rubrique (elle poussait les produits d'environ 90 px)");
  assert.match(page, /\{record\?\.intro_text && \(\s*<div className="category-intro" data-testid="category-intro">/, "le bloc n'existe que s'il y a un texte");
  assert.doesNotMatch(catalogCss, /\.category-intro > div/, "plus de cadre d'image dans l'introduction");
  assert.match(read("components/catalog/atlas.tsx"), /record\?\.image_sha256\s*\?\s*<div className="cx-atlas-media"><MediaImage sha256=\{record\.image_sha256\}/, "l'atlas garde l'image de l'univers");
  assert.match(read("components/content/sections.tsx"), /imageSha: category\.image_sha256 \?\? null/, "les couvertures gardent l'image de la rubrique");
});

test("P2 PARCOURS (L4, ≤ 760) : les cibles de 44 px se chevauchent ; le cercle du cœur est au-dessus de « Comparer », aucun point du cercle ne déclenche l'autre bouton", () => {
  // Hors de toute media query : vaut à 1440 (1 px de chevauchement) comme sous 760 px (6,5 px sur 27 avant correction).
  const rule = /\n\.cx-fav > :first-child > span\[aria-hidden="true"\] \{ position: relative; z-index: 1; \}/.exec(catalogCss);
  assert.ok(rule, "le cercle (et lui seul) du premier bouton passe devant");
  assert.equal(catalogCss.lastIndexOf("@media", rule.index) < catalogCss.lastIndexOf("\n}", rule.index), true, "règle hors media query");
  const card = read("components/catalog/catalog-card.tsx");
  assert.match(card, /<div className="cx-fav" data-testid="card-actions">\s*<WishlistButton [^>]*variant="icon" \/>\s*<CompareButton /, "le cœur est bien le premier bouton");
  // Calcul sous 760 px : la cible du cœur dépasse son cercle de (44 − 27) / 2 = 8,5 px ; la marge de −14 px met la cible de « Comparer » 14 − 8,5 = 5,5 px sur ce cercle.
  const overlapOnHeartCircle = 14 - (44 - 27) / 2;
  assert.ok(overlapOnHeartCircle > 0 && /\.cx-fav > \* \+ \* \{ margin-left: -14px; \}/.test(catalogCss), "sans la règle, « Comparer » recouvrirait le cercle du cœur");
});
