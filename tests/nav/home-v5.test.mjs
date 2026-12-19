// Accueil V5 (spec 01 UX-C03 ; décisions EC A à D du 13/12 ; B12, N) : les blocs publiés de « / » vont dans les emplacements de la maquette, l'ordre publié
// jouant dans chacun ; une référence absente retire sa carte, pas le bloc ; la gamme vient de own_range, jamais du nom d'une catégorie ; l'ordre des
// univers est celui de la navigation publiée. Rendu serveur de app/page.tsx avec des données inventées, sans base ni navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { buildNavigation } from "../../lib/site-catalog/navigation.ts";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function load(file, stubs) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
    const localRequire = (name) => {
      if (Object.hasOwn(stubs, name)) return stubs[name];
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

const NOW = "2026-12-13T12:00:00Z";
const key = (n) => `PF-${String(n).padStart(9, "0")}`;
const fam = (n, category, extra = {}) => ({ public_family_key: key(n), slug: `f${n}`, name: `Famille ${n}`, primary_category_key: category, secondary_category_keys: [], image_main_sha256: "", axes: [], items: [{ public_item_key: `PI-${n}`, variant_axes: {}, windows: [] }], ...extra });
const categories = [
  { category_key: "sport", name: "Sport", parent_category_key: null, position: 2 },
  { category_key: "urbain", name: "Mobilier urbain", parent_category_key: null, position: 1 },
];
const families = [fam(1, "urbain", { own_range: true }), fam(2, "urbain", { own_range: true }), fam(3, "sport"), fam(4, "sport", { own_range: true }), fam(5, "urbain")];
const selection = (title, source, keys, shown = keys.length) => ({ type: "selection", data: { title, source, families: keys, shown, rotation: "fixed" } });

function render(sections, { promo = ["f3", "f5"] } = {}) {
  const page = sections === null ? null : { key: "k", slug: "/", title: "Accueil", revision: 1, nav: { showInBar: false, order: 0 }, seo_title: "", seo_description: "", canonical: "", sections };
  const stubs = {
    "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
    "@/components/site/media-image": { MediaImage: () => React.createElement("img") },
    "@/components/site/list-buttons": { WishlistButton: () => null, CompareButton: () => null },
    "@/components/home/hero-carousel": { HeroCarousel: ({ slides }) => React.createElement("div", { "data-testid": "hero", "data-slides": JSON.stringify(slides) }) },
    "@/components/content/sections": { PageSections: ({ page: p }) => React.createElement("div", { "data-testid": "rest", "data-types": p.sections.map((s) => s.type).join(",") }) },
    "@/lib/site-content/source": { getEditorialSet: async () => (page ? { pages: [page], merchandising: [] } : null) },
    "@/lib/site-content/metadata": { editorialMetadata: () => ({}) },
    "@/lib/site-catalog/page": { catalogForPage: async () => ({ categories, families, meta: { data_label: "PRODUCTION", payload_sha256: "x" } }) },
    "@/lib/site-shop/source": { getShopSettings: async () => ({ deliveryNotice: "Livraison incluse", openingHours: "Lun–Sam", noveltyDays: 60, noveltyCount: 24 }) },
    "@/lib/site-catalog/clock": { serverNowUtc: () => NOW },
    "@/lib/site-catalog/listing-price": { familyPrice: () => ({ amount: "10.00", basis: "HT" }), familyUnpriced: () => "QUOTE_ONLY" },
    "@/lib/site-catalog/media-policy": { imagesAllowed: () => true },
    "@/lib/site-catalog/basis": { catalogBasis: () => "HT" },
    "@/lib/site-catalog/merchandising": { isPromoNow: (f) => promo.includes(f.slug), novelFamilies: () => [] },
    "@/components/checkout/closed-notice": { onlineRequestClosed: () => false },
    "@/components/site/catalog-views": { navigationOf: (c) => buildNavigation(c.categories, c.families), familyCard: (f) => ({ slug: f.slug, name: f.name, description: "", imageSha: "", variantCount: 1 }) },
  };
  const Home = load("app/page.tsx", stubs).default;
  return Home().then((tree) => renderToStaticMarkup(tree));
}
const slides = (html) => JSON.parse(/data-slides="([^"]*)"/.exec(html)[1].replace(/&quot;/g, '"'));
const slugsIn = (html, testid) => {
  const at = html.indexOf(`data-testid="${testid}"`);
  assert.ok(at >= 0, `${testid} absent`);
  const end = html.indexOf("</section>", at);
  return [...html.slice(at, end).matchAll(/href="\/famille\/(f\d+)"/g)].map((m) => m[1]).filter((s, i, a) => a.indexOf(s) === i);
};

test("B : chaque bloc « hero » en cours est une diapo, dans l'ordre publié ; lien local ou /catalogue ; sans bloc, une seule diapo sans image", async () => {
  const html = await render([
    { type: "hero", data: { title: "Un", text: "Texte", link: "/promotions", linkLabel: "Voir", imageSha: "a".repeat(64) } },
    { type: "faq", data: { questions: [{ question: "Q", answer: "R" }] } },
    { type: "hero", data: { title: "Deux", link: "https://ailleurs.example" } },
  ]);
  assert.deepEqual(slides(html).map((s) => [s.title, s.href, s.linkLabel, s.imageSha !== null]), [["Un", "/promotions", "Voir", true], ["Deux", "/catalogue", "Explorer le catalogue", false]]);
  const none = slides(await render([]));
  assert.equal(none.length, 1);
  assert.equal(none[0].imageSha, null, "aucune photo empruntée à une famille");
});

test("A : emplacements V5 dans l'ordre de la maquette, quel que soit l'ordre publié ; les autres blocs après, comme avant", async () => {
  const html = await render([
    { type: "product_carousel", data: { title: "Chaque espace", families: [key(5), key(1)] } },
    { type: "faq", data: { questions: [{ question: "Q", answer: "R" }] } },
    selection("Nouveautés", "novelties", [key(2), key(3)]),
    selection("Offres", "promotions", [key(1), key(3), key(5)]),
    selection("Gamme", "own_range", [key(4), key(2)]),
    { type: "hero", data: { title: "Un" } },
  ]);
  const order = ["hero", "service-quote", "home-campaign", "home-offers", "home-universes", "home-dated", "home-rail", "rest"].map((id) => html.indexOf(`data-testid="${id}"`));
  assert.ok(order.every((at) => at >= 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "emplacements dans l'ordre de la maquette");
  assert.deepEqual(slugsIn(html, "home-campaign"), ["f2"], "campagne : 1re famille du bloc own_range en couverture (lien gamme), la 2e en panneau");
  assert.match(html, /<h2>Gamme<\/h2>/);
  assert.deepEqual(slugsIn(html, "home-offers"), ["f3", "f5"], "offres : seulement les familles du bloc en promotion à cet instant");
  assert.deepEqual(slugsIn(html, "home-dated"), ["f2", "f3"]);
  assert.match(html, /data-testid="rest" data-types="faq"/);
});

test("B12 : une référence absente retire sa carte, jamais le bloc ; sans product_carousel, le repli « À découvrir au catalogue »", async () => {
  const html = await render([{ type: "product_carousel", data: { title: "Rail", families: [key(99), key(1), key(98)] } }]);
  assert.deepEqual(slugsIn(html, "home-rail"), ["f1"]);
  assert.doesNotMatch(html, /À découvrir au catalogue/);
  const fallback = await render([]);
  assert.match(fallback, /id="familles"[^>]*>.*À découvrir au catalogue/s);
  assert.match(fallback, /class="cx-cards"/, "repli en cartes E (décision EC)");
  assert.doesNotMatch(fallback, /free-delivery|Livraison incluse<\/span>/, "aucun badge de livraison écrit en dur sur les cartes");
  assert.doesNotMatch(fallback, /home-rail|home-offers|home-dated/, "aucun rail ni offre sans bloc publié");
});

test("index des univers : l'ordre publié de la navigation (positions), sinon celui du bloc ; liens vers l'atlas", async () => {
  const cells = (html) => [...html.matchAll(/href="\/categorie\/([a-z]+)" class="universe-cell"/g)].map((m) => m[1]);
  assert.deepEqual(cells(await render([])), ["urbain", "sport"], "positions publiées : Mobilier urbain (1) avant Sport (2), pas l'ordre du fichier");
  assert.deepEqual(cells(await render([{ type: "category_grid", data: { title: "Nos univers", categories: ["sport", "urbain", "inconnue"] } }])), ["sport", "urbain"], "ordre du bloc ; une rubrique inconnue est retirée seule");
});

test("N : la campagne sans bloc suit own_range publié ; aucune gamme reconnue par le nom d'une catégorie", async () => {
  const html = await render([]);
  assert.deepEqual(slugsIn(html, "home-campaign"), ["f2", "f4"], "couverture f1 (lien gamme), panneau f2, objet f4 : own_range = vrai, ordre du catalogue");
  assert.match(html, /3 produits PRO-INTENS®/);
  const source = fs.readFileSync(path.join(root, "app/page.tsx"), "utf8");
  assert.doesNotMatch(source, /pro\[\\s-\]\?intens|findNode/);
});

test("services : livraison des réglages, devis (ou contact si fermé), faits discrets ; aucune bande de devis à part", async () => {
  const html = await render([]);
  assert.match(html, /data-testid="service-delivery"[^>]*>.*Livraison incluse/s);
  // Décision EC W : la demande de devis exige un article (devis libre bloqué) ; le service mène au contact et ne promet pas de recherche.
  assert.match(html, /href="\/contact" class="service" data-testid="service-quote"><svg[^]*?<h2>Devis sur mesure<\/h2><p>Décrivez votre besoin, nous vous répondons\.<\/p>/);
  assert.doesNotMatch(html, /href="\/devis"|nous recherchons/);
  // Q18-007 : la ligne ne dit plus que le nombre de références servi — ni horaires ni base fiscale.
  assert.match(html, /data-testid="trust-bar"[^>]*><li>5 références au catalogue<\/li><\/ul>/);
  assert.doesNotMatch(html, /quote-banner|aria-label="Parcourir les catégories"/);
});

test("X : une sélection sans titre publié n'a ni h2 vide ni surtitre ; le rail garde un nom accessible", async () => {
  const html = await render([selection(undefined, "novelties", [key(2), key(3)])]);
  const at = html.indexOf('data-testid="home-dated"');
  const block = html.slice(html.lastIndexOf("<section", at), html.indexOf("</section>", at));
  assert.doesNotMatch(block, /<h2/);
  assert.match(block, /aria-label="Sélection de produits"/);
});

test("Y : le défilement du hero s'arrête quand le méga-menu ou le tiroir du panier sont ouverts (sélecteur aligné sur leur balisage réel)", () => {
  const hero = fs.readFileSync(path.join(root, "components/home/hero-carousel.tsx"), "utf8");
  assert.match(hero, /OVERLAY_OPEN = '\.site-catalogue-trigger\[aria-expanded="true"\], dialog\[data-testid="cart-drawer"\]\[open\]'/);
  assert.match(hero, /if \(!many \|\| paused \|\| held \|\| overlay\) return;/);
  assert.match(hero, /attributeFilter: \["aria-expanded", "open"\]/);
  const menu = fs.readFileSync(path.join(root, "components/layout/category-menu.tsx"), "utf8");
  assert.match(menu, /aria-expanded=\{open\}[\s\S]{0,200}className="site-catalogue-trigger"/, "le bouton Catalogue porte la classe et l'état");
  const drawer = fs.readFileSync(path.join(root, "components/cart/cart-drawer.tsx"), "utf8");
  assert.match(drawer, /<dialog[\s\S]{0,1200}?data-testid="cart-drawer"/, "le tiroir est un <dialog> repérable");
});

test("rail grand format sans titre publié : ni h2 ni surtitre, aucun titre écrit en dur (décision EC 2)", async () => {
  const html = await render([{ type: "product_carousel", data: { families: [key(1)] } }]);
  const at = html.indexOf('data-testid="home-rail"');
  const block = html.slice(html.lastIndexOf("<section", at), html.indexOf("</section>", at));
  assert.doesNotMatch(block, /<h2|Chaque espace|Sélection pour vos projets/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, "app/page.tsx"), "utf8"), /Chaque espace a ses besoins/);
});

test("P2 : le prix des offres est le rendu des cartes E (seuil, conditionnement, minimum), pas une copie", () => {
  const source = fs.readFileSync(path.join(root, "components/home/home-v5.tsx"), "utf8");
  assert.match(source, /import \{ CardPrice \} from "@\/components\/catalog\/catalog-card";/);
  assert.match(source, /<CardPrice from=\{d\.from\} unpriced=\{d\.unpriced\} \/>/);
  assert.doesNotMatch(source, /DealPrice|À partir de \{money/);
});

test("P3 : le hero a une hauteur minimale, jamais fixe ; un titre long se replie sans être coupé", () => {
  const css = fs.readFileSync(path.join(root, "components/home/home.css"), "utf8");
  assert.doesNotMatch(css, /\.hero\.full \{ height:/);
  assert.match(css, /\.mag-home \.hero\.full \{ min-height: 360px;/);
  assert.match(css, /\.hero-copy \{ position: relative; min-height: inherit;/);
});

test("axe (test:ui du PC à 1a0630bf) : numéro des univers au jeton du socle, jamais un gris sous 4,5:1 ; services titrés h2, aucun h3 sans h2 avant", async () => {
  const css = fs.readFileSync(path.join(root, "components/home/home.css"), "utf8");
  assert.match(css, /\.universe-cell small \{[^}]*color: var\(--h-muted\)/, "jeton --h-muted (= --color-ink-2 du socle, 5,9:1 sur blanc)");
  assert.doesNotMatch(css, /#85878b/i, "3,6:1 sur blanc : sous le seuil AA de 4,5:1");
  const ratio = (a, b) => { const l = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }; const [x, y] = [l(a), l(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const ink2 = /--color-ink-2:\s*(#[0-9a-f]{6})/i.exec(fs.readFileSync(path.join(root, "app/globals.css"), "utf8"))?.[1];
  assert.ok(ink2 && ratio(ink2, "#ffffff") >= 4.5, `--color-ink-2 ${ink2} : au moins 4,5:1 sur blanc`);
  assert.doesNotMatch(css, /\.service h3/, "les règles suivent le titre h2");
  const html = await render([]);
  const services = html.slice(html.indexOf('aria-label="Nos services"'), html.indexOf("</section>", html.indexOf('aria-label="Nos services"')));
  assert.match(services, /<h2>Livraison incluse<\/h2>/);
  assert.doesNotMatch(services, /<h3/, "aucun h3 sans h2 avant lui (heading-order)");
});

test("cible ≥ 24 px (test:ui du PC à 8e7a76cf, storefront.ui:517) : les liens .ed-link de l'accueil, dont « Tous les univers », ont une hauteur minimale de 24 px", async () => {
  const css = fs.readFileSync(path.join(root, "components/home/home.css"), "utf8");
  assert.match(css, /\.mag-home \.ed-link \{ display: inline-flex; align-items: center;[^}]*min-height: 24px;/);
  const html = await render([]);
  assert.match(html, /<a href="\/catalogue" class="ed-link">Tous les univers <svg/, "le lien rendu porte bien la classe .ed-link");
});

test("Q18-019 : sans titre publié, l'index s'appelle « Nos univers » ; un titre saisi l'emporte ; grille à 2, 3 puis 5 colonnes dès 1100 px", async () => {
  const heading = (html) => /<h2 id="home-univers">([^<]*)<\/h2>/.exec(html)?.[1];
  assert.equal(heading(await render([])), "Nos univers");
  assert.equal(heading(await render([{ type: "category_grid", data: { title: "Titre inventé", categories: ["sport"] } }])), "Titre inventé");
  const css = fs.readFileSync(path.join(root, "components/home/home.css"), "utf8");
  const columns = (block) => /\.universe-grid \{[^}]*?grid-template-columns: repeat\((\d)/.exec(block)?.[1];
  const media = (query) => css.slice(css.indexOf(`@media (${query})`)).split(/\n}/)[0];
  assert.equal(columns(css), "3", "entre le téléphone et 1099 px");
  assert.ok(css.includes("@media (min-width: 1100px)"), "palier 1100 px");
  assert.equal(columns(media("min-width: 1100px")), "5");
  assert.equal(columns(media("max-width: 700px")), "2");
});
