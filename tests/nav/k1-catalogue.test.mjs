// Lot K1 (V5.2, accord EC du 18/12) : lignes de QA LECTURE_STYLES hors du lot L4, valeurs gagnantes de la maquette V5 ; palette du site et gardes de cible intactes.
// Lecture des feuilles et du composant ; la mesure à l'écran (styles.py) est rejouée au gate sur le PC.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const catalogCss = read("components/catalog/catalog.css");
const homeCss = read("components/home/home.css");
const familyCard = read("components/home/family-card.tsx");

/** Corps des blocs « @media <query> { … } » de la feuille, accolades appariées. */
function mediaBlocks(css, query) {
  const out = [];
  let at = css.indexOf(`@media ${query} {`);
  while (at !== -1) {
    let depth = 0, i = css.indexOf("{", at);
    const start = i + 1;
    for (; i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}" && --depth === 0) break;
    }
    out.push(css.slice(start, i));
    at = css.indexOf(`@media ${query} {`, i);
  }
  return out.join("\n");
}
/** Feuille sans ses blocs @media : les règles qui valent à toutes les largeurs. */
function outsideMedia(css) {
  let out = "", depth = 0, inMedia = 0;
  for (let i = 0; i < css.length; i++) {
    if (css.startsWith("@media", i) && depth === 0) inMedia = 1;
    const c = css[i];
    if (c === "{") depth++;
    if (!inMedia) out += c;
    if (c === "}" && --depth === 0 && inMedia) inMedia = 0;
  }
  return out;
}

test("H-cat : le titre des pages du catalogue a celui de la maquette, 44 px, interligne 1,06, −0,035 em ; 32 px sous 760 px", () => {
  assert.match(outsideMedia(catalogCss), /\.cx-main h1 \{ font-size: 44px; line-height: 1\.06; font-weight: 650; letter-spacing: -\.035em; overflow-wrap: anywhere; \}/);
  assert.match(mediaBlocks(catalogCss, "(max-width: 760px)"), /\.cx-main h1 \{ font-size: 32px; \}/);
  assert.doesNotMatch(catalogCss, /\.cx-main h1 \{ font-size: (clamp|34px|46px)/);
});

test("C9 : les champs prix Min et Max sont à angles droits et en 12 px ; hauteur de 39 px et bordure gardées", () => {
  const rule = outsideMedia(catalogCss).match(/\.sx-filter-prices input \{[^}]*\}/)?.[0] ?? "";
  assert.match(rule, /border-radius: 0;/);
  assert.match(rule, /font-size: 12px;/);
  assert.match(rule, /height: 39px;/);
  assert.match(rule, /border: 1px solid var\(--cx-line-strong\);/);
});

test("H-une : les titres des grandes cartes de l'accueil sont en 600 et −0,032 em, à la taille de la maquette à toutes les largeurs (23 à 30 px)", () => {
  assert.match(outsideMedia(homeCss), /\.mag-home \.big-title h3 \{ font-size: var\(--card-title-size\); line-height: 1\.12; min-height: 2\.24em; font-weight: 600; letter-spacing: -\.032em;/);
  assert.match(homeCss, /\.mag-home \.big-card \{ --card-title-size: clamp\(23px, 2\.1vw, 30px\);/);
  // Le site posait 27 px sous 700 px ; en V5, #ecran .mag-home .big-card h3 (design-v5.css:62) garde le clamp, soit 23 px à 390.
  assert.doesNotMatch(homeCss, /--card-title-size: 27px/);
});

test("H-rail : le titre d'une sélection datée est celui de la maquette (h2.section-title : 28 px, interligne 1,16, 600, −0,032 em ; 24 px sous 700 px)", () => {
  assert.match(outsideMedia(homeCss), /\.mag-home \.dated-section \.large-rail-heading h2 \{ font-size: 28px; line-height: 1\.16; font-weight: 600; letter-spacing: -\.032em; \}/);
  assert.match(mediaBlocks(homeCss, "(max-width: 700px)"), /\.mag-home \.dated-section \.large-rail-heading h2 \{ font-size: 24px; \}/);
  // Le rail grand format « product_carousel » garde son titre de 29 à 44 px (editorial.css:69).
  assert.match(outsideMedia(homeCss), /\.mag-home \.large-rail-heading h2 \{ font-size: clamp\(29px, 3\.3vw, 44px\);/);
});

test("E8 : l'accueil n'a plus de marge haute, le hero suit l'en-tête comme dans la maquette, à toutes les largeurs", () => {
  const block = homeCss.match(/^\.mag-home \{[^}]*\}/m)?.[0] ?? "";
  assert.match(block, /padding-top: 0;/);
  assert.doesNotMatch(homeCss, /\.mag-home \{ padding-top: (16|24)px; \}/);
});

test("T8 : le nom d'une carte Famille (produits similaires, complémentaires, pages de contenu) a la graisse et l'interligne de la maquette", () => {
  const name = familyCard.match(/<span className="([^"]*)" data-testid="family-card-name">\{data\.name\}<\/span>/)?.[1] ?? "";
  assert.ok(name !== "", "le nom de la carte est repérable");
  for (const cls of ["text-[14px]", "font-[560]", "leading-[1.25]", "tracking-[-0.025em]"]) assert.ok(name.split(" ").includes(cls), `${cls} attendu dans « ${name} »`);
  assert.ok(!/\btext-lg\b|\bfont-bold\b/.test(name), "plus de 18 px en gras");
});

test("axe aria-allowed-role (même défaut que le panier, TRANSACTION 180b17fd) : une ligne de l'index est un div role=listitem, plus un article ; classe et data-testid gardés", () => {
  const index = read("components/catalog/catalog-index.tsx");
  assert.match(index, /<div key=\{c\.slug\} className="cx-indexrow" role="listitem" data-testid="family-card" data-slug=\{c\.slug\}>/);
  // Aucun élément à rôle implicite (article, section, aside, nav, header, footer, li) ne reçoit role="listitem" dans le catalogue ni l'accueil.
  for (const dir of ["components/catalog", "components/home"]) {
    for (const file of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(".tsx"))) {
      assert.doesNotMatch(read(`${dir}/${file}`), /<(article|section|aside|nav|header|footer|li)\b[^>]*role="listitem"/, `${dir}/${file}`);
    }
  }
});
