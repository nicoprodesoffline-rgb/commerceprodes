// Lot K2 (V5.2, EC du 18/12) : l'accueil et l'index des univers avec un jeu de la forme des données DEMO (séq. 41–44 : 16 univers de niveau 1 non vides,
// page « / » publiée avec un hero, une sélection de 8 familles dont 7 photographiées et une grille de catégories ; 6 univers sur 16 ont une couverture).
// Tout est INVENTÉ ici (noms, clés, empreintes) : aucune donnée réelle. Rendu serveur de app/page.tsx et de l'atlas, sans base ni navigateur.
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

// --- Jeu synthétique de la forme DEMO ---------------------------------------------------------------------------------------------------------------
const NOW = "2026-12-18T09:00:00Z";
const sha = (n) => n.toString(16).padStart(64, "0");
const two = (n) => String(n).padStart(2, "0");
const UNIVERSES = 16;
// 16 univers publiés (positions 1 à 16, rangés à l'envers dans le fichier) + 1 univers vide, qui ne doit apparaître nulle part ; 6 couvertures.
const categories = [];
for (let u = UNIVERSES; u >= 1; u--) {
  categories.push({ category_key: `u${two(u)}`, name: `Univers inventé ${two(u)}`, parent_category_key: null, position: u, ...(u <= 6 ? { image_sha256: sha(1000 + u) } : {}) });
  categories.push({ category_key: `u${two(u)}-a`, name: `Rubrique ${two(u)} A`, parent_category_key: `u${two(u)}`, position: 1 });
  categories.push({ category_key: `u${two(u)}-b`, name: `Rubrique ${two(u)} B`, parent_category_key: `u${two(u)}`, position: 2 });
}
categories.push({ category_key: "u99", name: "Univers inventé vide", parent_category_key: null, position: 99 });
let n = 0;
const families = [];
for (let u = 1; u <= UNIVERSES; u++) for (const sub of ["a", "b"]) for (let k = 0; k < 2; k++) {
  n++;
  families.push({ public_family_key: `PF-${String(n).padStart(9, "0")}`, slug: `demo-${n}`, name: `Famille inventée ${n}`, primary_category_key: `u${two(u)}-${sub}`, secondary_category_keys: [], image_main_sha256: n % 8 === 0 ? "" : sha(n), axes: [], items: [{ public_item_key: `PI-${n}`, variant_axes: {}, windows: [] }] });
}
// Sélection de 8 familles, dont une sans photo (7/8), prises dans 8 univers différents, dans un ordre publié qui n'est pas celui du catalogue.
const picked = [29, 3, 17, 8, 41, 55, 12, 60].map((i) => families[i - 1]);
assert.equal(picked.filter((f) => f.image_main_sha256 === "").length, 1, "jeu : 7 familles photographiées sur 8");
const gridOrder = [3, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((u) => `u${two(u)}`);
const HERO = { type: "hero", data: { title: "Titre inventé du hero", text: "Phrase inventée.", link: "/catalogue", linkLabel: "Explorer le catalogue", imageSha: sha(9001) } };
const selection = (source) => ({ type: "selection", data: { title: "Sélection inventée", source, families: picked.map((f) => f.public_family_key), shown: 8, rotation: "fixed" } });
const GRID = { type: "category_grid", data: { title: "Explorer le catalogue", categories: [...gridOrder, "u99", "inconnue"] } };

function renderHome(sections, { label = "DEMO" } = {}) {
  const page = { key: "k", slug: "/", title: "Accueil", revision: 1, nav: { showInBar: false, order: 0 }, seo_title: "", seo_description: "", canonical: "", sections };
  const stubs = {
    "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
    "@/components/site/media-image": { MediaImage: ({ sha256 }) => (sha256 ? React.createElement("img", { "data-sha": sha256 }) : React.createElement("span", { "data-testid": "media-missing" })) },
    "@/components/site/list-buttons": { WishlistButton: () => null, CompareButton: () => null },
    "@/components/home/hero-carousel": { HeroCarousel: ({ slides }) => React.createElement("div", { "data-testid": "hero", "data-slides": JSON.stringify(slides) }) },
    "@/components/content/sections": { PageSections: ({ page: p }) => React.createElement("div", { "data-testid": "rest", "data-types": p.sections.map((s) => s.type).join(",") }) },
    "@/lib/site-content/source": { getEditorialSet: async () => ({ pages: [page], merchandising: [] }) },
    "@/lib/site-content/metadata": { editorialMetadata: () => ({}) },
    "@/lib/site-catalog/page": { catalogForPage: async () => ({ categories, families, meta: { data_label: label, payload_sha256: "x" } }) },
    "@/lib/site-shop/source": { getShopSettings: async () => ({ deliveryNotice: "Livraison inventée", openingHours: "Horaires inventés", noveltyDays: 60, noveltyCount: 24 }) },
    "@/lib/site-catalog/clock": { serverNowUtc: () => NOW },
    "@/lib/site-catalog/listing-price": { familyPrice: () => ({ amount: "10.00", basis: "HT" }), familyUnpriced: () => "QUOTE_ONLY" },
    "@/lib/site-catalog/basis": { catalogBasis: () => "HT" },
    "@/lib/site-catalog/merchandising": { isPromoNow: () => false, novelFamilies: () => [] },
    "@/components/checkout/closed-notice": { onlineRequestClosed: () => false },
    "@/components/site/catalog-views": { navigationOf: (c) => buildNavigation(c.categories, c.families), familyCard: (f) => ({ slug: f.slug, name: f.name, description: "", imageSha: "", variantCount: 1 }) },
  };
  // La politique d'images est la vraie (lib/site-catalog/media-policy.ts), lue avec l'environnement du test : SITE_ENV absent.
  const Home = load("app/page.tsx", stubs).default;
  return Home().then((tree) => renderToStaticMarkup(tree));
}
const slides = (html) => JSON.parse(/data-slides="([^"]*)"/.exec(html)[1].replace(/&quot;/g, '"'));
const section = (html, testid) => {
  const at = html.indexOf(`data-testid="${testid}"`);
  assert.ok(at >= 0, `${testid} absent`);
  return html.slice(at, html.indexOf("</section>", at));
};
const cardSlugs = (part) => [...part.matchAll(/href="\/famille\/(demo-\d+)"/g)].map((m) => m[1]).filter((s, i, a) => a.indexOf(s) === i);
const cells = (html) => [...html.matchAll(/href="\/categorie\/([a-z0-9-]+)" class="universe-cell"/g)].map((m) => m[1]);

// --- Accueil ------------------------------------------------------------------------------------------------------------------------------------------
test("hero publié : une diapo, son titre, sa phrase, son lien local et son image", async () => {
  const s = slides(await renderHome([HERO, selection("manual"), GRID]));
  assert.equal(s.length, 1);
  assert.deepEqual(s[0], { title: "Titre inventé du hero", text: "Phrase inventée.", href: "/catalogue", linkLabel: "Explorer le catalogue", imageSha: sha(9001) });
});

test("index des univers : les 16 univers non vides de la grille, dans l'ordre du bloc, numérotés 01 à 16 ; l'univers vide et la clé inconnue sont retirés seuls", async () => {
  const html = await renderHome([HERO, selection("manual"), GRID]);
  assert.deepEqual(cells(html), gridOrder);
  const index = section(html, "home-universes");
  assert.equal([...index.matchAll(/<small aria-hidden="true">(\d\d)<\/small>/g)].map((m) => m[1]).join(","), Array.from({ length: 16 }, (_, i) => two(i + 1)).join(","));
  assert.match(index, /<b>Univers inventé 03<\/b>/);
  assert.doesNotMatch(index, /Univers inventé vide/);
});

test("sans grille publiée : les 16 univers de la navigation, dans leur ordre publié (positions), pas l'ordre du fichier", async () => {
  assert.deepEqual(cells(await renderHome([HERO])), Array.from({ length: 16 }, (_, i) => `u${two(i + 1)}`));
});

test("sélection publiée (source libre) : un rail de 8 cartes dans l'ordre publié ; 7 photos, la 8e en état neutre, jamais retirée", async () => {
  const html = await renderHome([HERO, selection("manual"), GRID]);
  const rail = section(html, "home-dated");
  assert.deepEqual(cardSlugs(rail), picked.map((f) => f.slug));
  assert.equal((rail.match(/<img data-sha=/g) ?? []).length, 7);
  assert.equal((rail.match(/data-testid="media-missing"/g) ?? []).length, 1);
  assert.match(rail, /<h2 id="home-dated-0-h">Sélection inventée<\/h2>/);
  // Le surtitre de chaque carte est la rubrique d'ancrage de la famille dans la navigation publiée (nav.anchor), jamais inventé.
  assert.match(rail, /<span class="eyebrow">Rubrique 08 A<\/span><h3>Famille inventée 29<\/h3>/);
});

test("même sélection publiée en « own_range » : elle remplit la campagne (4 premières familles), pas un rail", async () => {
  const html = await renderHome([HERO, selection("own_range"), GRID]);
  assert.deepEqual(cardSlugs(section(html, "home-campaign")).sort(), picked.slice(1, 4).map((f) => f.slug).sort(), "couverture (lien gamme), puis 3 fiches");
  assert.match(section(html, "home-campaign"), /<p>Famille inventée 29<\/p>/);
  assert.equal(html.indexOf('data-testid="home-dated"'), -1);
});

test("sans « product_carousel » publié : le repli « À découvrir au catalogue » garde 12 familles, après l'index et la sélection", async () => {
  const html = await renderHome([HERO, selection("manual"), GRID]);
  const at = html.indexOf('id="familles"');
  assert.ok(at > html.indexOf('data-testid="home-universes"') && at > html.indexOf('data-testid="home-dated"'));
  assert.equal(cardSlugs(html.slice(at)).length, 12);
});

test("étiquette de génération : une génération « STAGING_FIXTURE » ne montre aucune photo (hero compris) hors recette privée ; toute autre étiquette les montre", async () => {
  const hidden = await renderHome([HERO, selection("manual"), GRID], { label: "STAGING_FIXTURE" });
  assert.equal(slides(hidden)[0].imageSha, null);
  assert.equal((section(hidden, "home-dated").match(/<img data-sha=/g) ?? []).length, 0);
  const shown = await renderHome([HERO, selection("manual"), GRID], { label: "DEMO" });
  assert.equal(slides(shown)[0].imageSha, sha(9001));
});

// --- Index du catalogue (atlas) --------------------------------------------------------------------------------------------------------------------
test("atlas : les 16 univers dans leur ordre publié ; couverture publiée pour 6, fond neutre au nom de l'univers pour les 10 autres", () => {
  const stubs = {
    "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
    "@/components/site/media-image": { MediaImage: ({ sha256 }) => React.createElement("img", { "data-sha": sha256 }) },
    "@/components/site/list-buttons": { WishlistButton: () => null, CompareButton: () => null },
  };
  const { Atlas } = load("components/catalog/atlas.tsx", stubs);
  const nav = buildNavigation(categories, families);
  const catalog = { categories, families, c0Generation: { snapshot: null } };
  const covers = [];
  for (let u = 1; u <= UNIVERSES; u++) {
    const html = renderToStaticMarkup(React.createElement(Atlas, { catalog, nav, root: nav.node(`u${two(u)}`), now: NOW, novelties: new Set() }));
    const roots = [...html.matchAll(/href="\/categorie\/(u\d\d)" class="cx-root/g)].map((m) => m[1]);
    assert.deepEqual(roots, Array.from({ length: UNIVERSES }, (_, i) => `u${two(i + 1)}`), "16 univers, dans l'ordre publié, sans l'univers vide");
    const feature = html.slice(html.indexOf("cx-atlas-feature"), html.indexOf("</section>", html.indexOf("cx-atlas-feature")));
    if (feature.includes(`data-sha="${sha(1000 + u)}"`)) covers.push(u);
    else assert.match(feature, new RegExp(`<div class="cx-atlas-neutral" aria-hidden="true">Univers inventé ${two(u)}</div>`));
    assert.equal((html.match(/class="cx-category"/g) ?? []).length, 2, `univers ${two(u)} : ses 2 rubriques`);
  }
  assert.deepEqual(covers, [1, 2, 3, 4, 5, 6]);
});
