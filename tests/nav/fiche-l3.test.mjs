// Lot L3 « coller à la maquette » (fiche et comparateur, demande de Nico relayée par EC le 14/12) : actions de fiche en liens texte avec icône, panneau de galerie
// gris encadré de hauteur fixe avec son compteur, grille de prix compacte (« Quantité choisie » sur la ligne, en-tête gardé : arbitrage de Nico), pastille collée
// au titre, cadre d'image de 268 px au comparateur (mesure 1:1 de la planche, accord EC du 14/12). Jamais de mention « Visuel de référence » (décision EC du 14/12 : affirmation de contenu inventée par le site).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const root = new URL("../../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8");
/** Charge un module du site avec des remplacements (même lecture que product-sheet.test.mjs) ; jamais mis en cache, chaque test a ses remplacements. */
function load(file, stubs = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("require", "module", "exports", code)((name) => {
    if (name in stubs) return stubs[name];
    if (name.startsWith("@/")) {
      const found = [".ts", ".tsx"].map((ext) => name.slice(2) + ext).find((candidate) => existsSync(new URL(candidate, root)));
      assert.ok(found, `Module introuvable : ${name}`);
      return load(found, stubs);
    }
    return require(name);
  }, module, module.exports);
  return module.exports;
}
const still = { ...React, useState: (v) => [v, () => {}], useRef: () => ({ current: [] }), useEffect: () => {} };

function listButtons(lists) {
  return load("components/site/list-buttons.tsx", {
    react: still,
    "@/components/site/local-list": {
      KEYS: { wishlist: "w", compare: "c" }, LIMITS: { w: 50, c: 4 },
      useLocalList: (key) => lists[key] ?? [], useCompareSlots: () => (lists.c ?? []).map((slug) => ({ id: slug, slug })), toggleInList: () => "added",
    },
  });
}
const classOf = (html, tag) => (new RegExp(`<${tag}[^>]*class="([^"]*)"`).exec(html) ?? [])[1] ?? "";

test("L3 : Ma sélection et Comparer en liens texte sur la fiche (sans cadre, cible de 34 px), état dit par aria-pressed et par le texte ; les autres écrans gardent leur dessin", () => {
  let b = listButtons({ w: [], c: [] });
  let html = renderToStaticMarkup(React.createElement(b.WishlistButton, { slug: "banc-invente", name: "Banc inventé", variant: "link" }));
  assert.match(html, /aria-pressed="false"/);
  assert.match(html, />Ma sélection</);
  assert.match(html, /<span class="sr-only"> : Banc inventé<\/span>/, "le nom du produit reste dit aux lecteurs d'écran");
  assert.match(classOf(html, "button"), /min-h-\[34px\]/);
  assert.doesNotMatch(classOf(html, "button"), /\bborder\b|rounded/, "un lien texte, pas une pilule encadrée");
  html = renderToStaticMarkup(React.createElement(b.CompareButton, { slug: "banc-invente", name: "Banc inventé", variant: "link" }));
  assert.match(html, />Comparer</);
  assert.doesNotMatch(classOf(html, "button"), /\bborder\b|rounded/);
  b = listButtons({ w: ["banc-invente"], c: ["banc-invente"] });
  html = renderToStaticMarkup(React.createElement(b.WishlistButton, { slug: "banc-invente", name: "Banc inventé", variant: "link" }));
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, />Dans ma sélection</, "l'état est écrit, jamais dit par la couleur seule");
  html = renderToStaticMarkup(React.createElement(b.CompareButton, { slug: "banc-invente", name: "Banc inventé", variant: "link" }));
  assert.match(html, />Comparé</);
  html = renderToStaticMarkup(React.createElement(listButtons({}).WishlistButton, { slug: "banc-invente", name: "Banc inventé" }));
  assert.match(classOf(html, "button"), /\bborder\b/, "sans variante : le dessin d'avant (cartes de l'accueil, studio, sélection)");
});

test("L3 : Fiche PDF et Une question ? en liens texte avec icône ; la fiche passe la variante « link » ; la pastille est collée au-dessus du nom", () => {
  const { PdfDownload } = load("components/product/pdf-download.tsx");
  const html = renderToStaticMarkup(React.createElement(PdfDownload, { familyKey: "PF-INVENTE", layout: {} }));
  assert.match(html, /<svg aria-hidden="true"/);
  assert.match(html, /Fiche PDF/);
  assert.doesNotMatch(classOf(html, "a"), /underline|\bborder\b/);
  // Relecture PARCOURS (P3, 14/12) : la cible reste de 44 px ; la marge négative garde la ligne visible de 34 px.
  assert.match(classOf(html, "a"), /min-h-\[44px\]/);
  assert.match(classOf(html, "a"), /-my-\[5px\]/);
  const page = read("app/famille/[slug]/page.tsx");
  assert.match(page, /<WishlistButton [^>]*variant="link"/);
  assert.match(page, /<CompareButton [^>]*variant="link"/);
  const ask = page.slice(page.indexOf('data-testid="ask-about-product"') - 300, page.indexOf('data-testid="ask-about-product"'));
  assert.doesNotMatch(ask, /\bborder\b/);
  assert.match(ask, /min-h-\[44px\] -my-\[5px\]/, "« Une question ? » garde une cible de 44 px");
  assert.match(page, /badge=\{isPromoNow\(family, instant\) &&/, "la pastille passe par la fiche, plus au-dessus d'elle");
  const box = read("components/product/family-buy-box.tsx");
  const heading = box.slice(box.indexOf('data-testid="product-heading"'));
  assert.ok(heading.indexOf("{badge &&") >= 0 && heading.indexOf("{badge &&") < heading.indexOf('<h1 id="buy-h"'), "pastille dans l'intro, juste avant le nom");
  assert.match(box, /min-\[1051px\]:items-center" data-testid="product-heading"/, "actions centrées sur l'intro, à hauteur de la description");
});

test("L3 : galerie en panneau gris clair encadré de hauteur fixe, compteur dans le panneau, aucune mention « Visuel de référence »", () => {
  const { Gallery } = load("components/product/gallery.tsx", {
    react: still,
    "@/components/site/media-policy": { useShowImages: () => true },
    "@/components/site/media-image": { MediaImage: (props) => React.createElement("img", { alt: props.alt, className: props.className }) },
  });
  const html = renderToStaticMarkup(Gallery({ familyName: "Banc inventé", images: [{ sha256: "a".repeat(64), caption: "Vue principale" }, { sha256: "b".repeat(64), caption: "Vue de côté" }] }));
  const figure = classOf(html, "figure");
  for (const rule of [/\bborder\b/, /bg-surface-subtle/, /aspect-\[1\.35\]/, /md:aspect-\[1\.5\]/]) assert.match(figure, rule);
  const inside = html.slice(html.indexOf("<figure"), html.indexOf("</figure>"));
  assert.match(inside, /data-testid="gallery-count"[^>]*>1(<!-- -->)? \/ (<!-- -->)?2</, "le compteur est dans le panneau");
  assert.match(inside, /mix-blend-multiply/, "le blanc de l'image se fond dans le gris du panneau");
  for (const file of ["components/product/gallery.tsx", "components/site/selection-views.tsx"]) assert.doesNotMatch(read(file), /Visuel de référence/i);
});

test("L3 : grille de prix compacte, « Quantité choisie » en petit sur la ligne, en-tête Quantité / Prix unitaire gardé (arbitrage de Nico)", () => {
  const { PriceGrid } = load("components/product/price-grid.tsx", {
    "@/components/site/format": { money: (v) => `${v} €`, basisLabel: () => "HT", quantityRange: (min, max) => `${min} à ${max}` },
  });
  const row = (tier, max, rate) => ({ tier_quantity: tier, selected: true, error_codes: [], rate_id: rate, unit_amount: "10.00", currency: "EUR", tax_basis_or_status: "HT", quantity_min: tier, quantity_max: max });
  const html = renderToStaticMarkup(React.createElement(PriceGrid, { rows: [row(1, 4, "r1"), row(5, 9, "r5")], selectedRateId: "r1" }));
  assert.equal((html.match(/<th scope="col"/g) ?? []).length, 2, "l'en-tête de colonnes reste");
  assert.match(html, /<th scope="col"[^>]*>Quantité<\/th>/);
  const current = html.slice(html.indexOf('aria-current="true"'), html.indexOf("</tr>", html.indexOf('aria-current="true"')));
  const chosen = /<span class="([^"]*)">Quantité choisie<\/span>/.exec(current);
  assert.ok(chosen, "la ligne choisie le dit");
  assert.doesNotMatch(chosen[1], /\bblock\b/, "sur la même ligne que la quantité");
  assert.match(current.replace(/<[^>]+>/g, ""), /1 à 4 Quantité choisie/, "une espace sépare la quantité de la mention (relecture PARCOURS, P3)");
  assert.match(chosen[1], /text-\[10px\]/);
  for (const td of current.match(/<td class="[^"]*"/g)) assert.match(td, /\bpy-2\b/, "lignes compactes");
});

test("L3 : comparateur, image dans un cadre gris clair de 268 px de haut sur ordinateur (planche à 1:1)", () => {
  const views = read("components/site/selection-views.tsx");
  const frame = /<div className="([^"]*)" data-testid="compare-image">/.exec(views);
  assert.ok(frame);
  for (const rule of [/md:h-\[268px\]/, /bg-surface-subtle/, /aspect-\[1\.7\]/]) assert.match(frame[1], rule);
});
