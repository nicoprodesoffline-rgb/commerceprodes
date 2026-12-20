// Retours Q18 (010, 019, 026, 027, 029, 030). Tout est INVENTÉ ici (noms, clés, empreintes, montants) : aucune donnée réelle.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as swatch from "../../lib/site-catalog/color-swatch.ts";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const base = {
  "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
  "@/components/site/media-image": { MediaImage: ({ sha256 }) => (sha256 ? React.createElement("img", { "data-sha": sha256 }) : React.createElement("span")) },
  "@/components/site/list-buttons": { WishlistButton: () => null, CompareButton: () => null },
  "@/lib/site-catalog/color-swatch": swatch,
  "@/components/catalog/studio": { StudioArea: ({ children }) => React.createElement(React.Fragment, null, children) },
  "@/components/checkout/closed-notice": { onlineRequestClosed: () => false },
};
function load(file, stubs = base) {
  const cache = new Map();
  function one(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
    const localRequire = (name) => {
      if (name in stubs) return stubs[name];
      if (name.endsWith(".css")) return {};
      if (name.startsWith("@/") || name.startsWith(".")) {
        const at = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        return one([at, `${at}.ts`, `${at}.tsx`].find((f) => fs.existsSync(f) && fs.statSync(f).isFile()));
      }
      return require(name);
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  }
  return one(path.join(root, file));
}
const sha = (n) => String(n).padStart(64, "0");
const categories = [
  { category_key: "u", name: "Univers inventé", parent_category_key: null },
  { category_key: "a", name: "Rubrique A", parent_category_key: "u" },
  { category_key: "b", name: "Rubrique B", parent_category_key: "u" },
  { category_key: "c", name: "Rubrique C", parent_category_key: "u" },
  { category_key: "vide", name: "Rubrique vide", parent_category_key: "u" },
];
const fam = (n, category) => ({ public_family_key: `PF-${String(n).padStart(9, "0")}`, slug: `famille-${n}`, name: n === 2 ? "Borne inventée" : `Table inventée ${n}`, primary_category_key: category, secondary_category_keys: [], image_main_sha256: sha(n), axes: [], items: [], own_range: true, characteristics: [{ label: "Matière", value: n % 2 ? "Acier" : "Bois" }] });
const families = Array.from({ length: 9 }, (_, i) => fam(i + 1, ["a", "b", "c"][i % 3]));
const catalog = { categories, families, meta: { data_label: "DEMO", payload_sha256: "x" }, c0Generation: { snapshot: null } };
/** Montants inventés par famille : 3 en promotion (25 %, 25 %, 33 %), les autres sans prix barré. */
const prices = { "famille-1": { amount: "75.00", reference: "100.00" }, "famille-2": { amount: "74.99", reference: "100.00" }, "famille-3": { amount: "20.00", reference: "30.00" } };
const priced = { ...base, "@/lib/site-catalog/listing-price": { familyPrice: (_c, f) => ({ basis: "HT", ...(prices[f.slug] ?? { amount: "50.00" }) }) } };
const { CollectionListing } = load("components/catalog/collection-listing.tsx", priced);
const list = (filterSet, sp = {}) => renderToStaticMarkup(React.createElement(CollectionListing, { catalog, base: families, action: "/x", sp, now: "2026-12-18T12:00:00Z", novelties: new Set(), formId: "f", label: "Liste", noun: "ici", empty: null, filterSet }));
const cards = (html) => (html.match(/data-testid="family-card"/g) ?? []).length;

test("Q18-029 : liste sans filtres ni barre des univers ; un filtre d'adresse ne retire rien en silence ; le tri et la vue restent", () => {
  const html = list("aucun", { matiere: "Bois", prix_min: "1000" });
  assert.equal(cards(html), 9);
  assert.doesNotMatch(html, /data-testid="(listing-controls|catstrip)"|aria-label="Filtres"/);
  assert.match(html, /data-testid="listing-sort"/);
  assert.match(html, /data-testid="view-toggle"/);
  assert.match(html, /class="cx-right">(?:(?!<\/div>)[\s\S])*<form id="f" class="contents" action="\/x" method="get">/, "le formulaire du tri est rangé avec lui");
  assert.doesNotMatch(html, /prix_min|matiere/);
});

test("Q18-030 : recherche, prix et promotion seulement ; taux réels arrondis à l'inférieur", () => {
  const html = list("prix-promo");
  assert.match(html, /name="q"/);
  assert.match(html, /name="prix_min"/);
  assert.doesNotMatch(html, /data-filter="(matiere|coloris|type|longueur|poids)"/);
  // 25,00 % et 25,01 % tombent sur −25 % ; 33,33 % sur −33 % ; jamais −34 %.
  assert.deepEqual([...html.matchAll(/name="promo" value="(\d+)"/g)].map((m) => m[1]), ["25", "33"]);
  assert.match(html, /−25 %<\/span><span class="text-ink-3">2</);
  assert.equal(cards(list("prix-promo", { promo: "25" })), 2);
  assert.equal(cards(list("prix-promo", { promo: ["25", "33"] })), 3);
  assert.equal(cards(list("prix-promo", { promo: "99" })), 9, "taux inconnu : ignoré");
  assert.equal(cards(list("prix-promo", { q: "borne" })), 1);
  assert.match(list("prix-promo", { q: "borne" }), /data-testid="active-filters"><li>Recherche : borne<\/li>/, "la recherche en cours est citée");
  assert.match(list("prix-promo", { q: "borne" }), /href="\/x" class="cx-link" data-testid="filters-reset"|data-testid="filters-reset"[^>]*href="\/x"/, "« Réinitialiser » l'efface comme les autres");
  assert.doesNotMatch(list("prix-promo", { q: "   " }), /data-testid="active-filters"/);
  assert.match(list("prix-promo", { q: "introuvable" }), /Aucune famille ne correspond à ces filtres\./);
  assert.equal(cards(list("tout", { q: "borne" })), 9, "les autres collections n'ont pas de recherche");
});

test("Q18-030 : bornes exactes 20, 25 et 30 % ; un centime de moins que la borne reste au taux inférieur", () => {
  const bounds = { "famille-1": "80.00", "famille-2": "75.00", "famille-3": "70.00", "famille-4": "80.01", "famille-5": "75.01", "famille-6": "70.01" };
  const { CollectionListing: Listing } = load("components/catalog/collection-listing.tsx", { ...base, "@/lib/site-catalog/listing-price": { familyPrice: (_c, f) => ({ basis: "HT", amount: bounds[f.slug] ?? "50.00", ...(bounds[f.slug] ? { reference: "100.00" } : {}) }) } });
  const html = renderToStaticMarkup(React.createElement(Listing, { catalog, base: families, action: "/x", sp: {}, now: "2026-12-18T12:00:00Z", novelties: new Set(), formId: "f", label: "Liste", noun: "ici", empty: null, filterSet: "prix-promo" }));
  const counted = [...html.matchAll(/name="promo" value="(\d+)"[\s\S]*?<span class="text-ink-3">(\d+)</g)].map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(counted, ["19:1", "20:1", "24:1", "25:1", "29:1", "30:1"]);
});

test("Q18-026, 029, 030 : les pages demandent le bon jeu de filtres ; le bandeau ne garde que le titre", () => {
  const gamme = read("app/gamme-pro-intens/page.tsx");
  assert.match(gamme, /filterSet="aucun"/);
  assert.match(gamme, /<h1 id="gamme-h">Gamme PRO-INTENS®<\/h1>/);
  assert.match(gamme, /\{ label: "Gamme PRO-INTENS®" \}/, "le fil d'Ariane porte aussi le ®");
  assert.doesNotMatch(gamme.replace(/\/\*[\s\S]*?\*\//g, ""), /Notre gamme propriétaire|Chorus Pro|NF certifié|gamme-count/);
  assert.match(read("app/nouveautes/page.tsx"), /filterSet="prix-promo"/);
});

const gammePage = (sections, live = (all) => all) => load("app/gamme-pro-intens/page.tsx", {
  ...base,
  "@/lib/site-content/source": { getEditorialSet: async () => (sections ? { pages: [{ slug: "/gamme-pro-intens", sections }] } : null) },
  "@/lib/site-content/blocks": { livePage: (p) => ({ ...p, sections: live(p.sections) }) },
  "@/lib/site-catalog/page": { catalogForPage: async () => catalog },
  "@/lib/site-shop/source": { getShopSettings: async () => ({ noveltyDays: 60, noveltyCount: 24 }) },
  "@/lib/site-catalog/clock": { serverNowUtc: () => "2026-12-18T12:00:00Z" },
  "@/lib/site-catalog/merchandising": { novelFamilies: () => [] },
  "@/components/catalog/collection-listing": { CollectionListing: () => null },
  "@/components/layout/breadcrumbs": { Breadcrumbs: () => null },
}).default({ searchParams: Promise.resolve({}) }).then(renderToStaticMarkup);
const entries = (html) => [...html.matchAll(/href="\/categorie\/([a-z]+)"/g)].map((m) => m[1]);

test("Q18-027 : les entrées suivent le bloc de la page de contenu, dans son ordre ; rubrique vide ou inconnue ignorée ; sans bloc, l'automatique", async () => {
  const chosen = await gammePage([{ type: "category_grid", data: { categories: ["c", "vide", "a", "inconnue"] } }]);
  assert.deepEqual(entries(chosen), ["c", "a"]);
  assert.match(chosen, new RegExp(`data-sha="${sha(3)}"`));
  assert.deepEqual(entries(await gammePage(null)), ["a", "b", "c"]);
});

test("Q18-027 : page créée dans l'éditeur (site_content.v2) : clé « /gamme-pro-intens », même page que /p/gamme-pro-intens, ordre coché respecté", async () => {
  const { pageFromV2 } = load("lib/site-content/v2.ts");
  const { editorialSlug } = load("lib/site-content/pages.ts");
  const page = pageFromV2({ key: "00000000-0000-4000-8000-000000000001", slug: "/gamme-pro-intens", title: "Page inventée", revision: 1, nav: { show_in_bar: false, order: 0 }, sections: [{ type: "category_grid", data: { categories: ["b", "c", "a"] } }] });
  assert.equal(editorialSlug(["gamme-pro-intens"]), page.slug, "adresse /p/… et clé lue par la gamme : la même page");
  assert.deepEqual(entries(await gammePage(page.sections)), ["b", "c", "a"]);
});

const banner = (html) => /class="v5-range-media">.*?data-sha="([^"]*)"/.exec(html)?.[1] ?? null;
const hero = (imageSha) => ({ type: "hero", data: { title: "Titre inventé", ...(imageSha ? { imageSha } : {}) } });
const textImage = (media_sha) => ({ type: "text_image", data: { text: "Texte inventé", media_sha, imageAlt: "Table inventée" } });

test("Q18-028 : la photo du bandeau est celle du premier bloc de la page qui porte une image", async () => {
  assert.equal(banner(await gammePage([hero(sha(7))])), sha(7));
  assert.equal(banner(await gammePage([textImage(sha(8)), hero(sha(7))])), sha(8), "l'ordre de la page décide, quel que soit le type");
  assert.equal(banner(await gammePage([hero(null), textImage(sha(8))])), sha(8), "un bandeau sans image ne compte pas");
});

test("Q18-028 : sans bloc portant une image, la photo reste celle du premier produit de la gamme", async () => {
  const first = banner(await gammePage(null));
  assert.equal(first, sha(1));
  assert.equal(banner(await gammePage([hero(null), { type: "category_grid", data: { categories: ["a"] } }])), first);
});

test("Q18-028 : image choisie dans l'éditeur (site_content.v2, image_sha256) reprise par la gamme ; un bloc hors de ses dates ne compte pas", async () => {
  const { pageFromV2 } = load("lib/site-content/v2.ts");
  const page = pageFromV2({ key: "00000000-0000-4000-8000-000000000001", slug: "/gamme-pro-intens", title: "Page inventée", revision: 1, nav: { show_in_bar: false, order: 0 }, sections: [{ type: "hero", data: { title: "Titre inventé", image_sha256: sha(9) } }] });
  assert.equal(banner(await gammePage(page.sections)), sha(9));
  assert.equal(banner(await gammePage(page.sections, () => [])), sha(1), "bloc écarté par livePage : comportement d'avant");
});

test("Q18-019 : jusqu'à 4 vignettes par univers, décoratives ; aucune photo : la case reste sans vignettes", () => {
  const { UniverseIndex } = load("components/home/home-v5.tsx", { ...base, "@/components/catalog/catalog-card": { CardPrice: () => null }, "@/components/home/rail-arrows": { RailArrows: () => null } });
  const html = renderToStaticMarkup(React.createElement(UniverseIndex, { title: "Titre", universes: [{ key: "u", name: "Avec", imageShas: [sha(1), sha(2)] }, { key: "v", name: "Sans", imageShas: [] }] }));
  assert.equal((html.match(/class="universe-thumbs" aria-hidden="true"/g) ?? []).length, 1);
  assert.equal((html.match(/<img /g) ?? []).length, 2);
  assert.match(read("app/page.tsx"), /UNIVERSE_THUMBS = 4/);
  assert.match(read("app/page.tsx"), /imageShas: images \?/, "photos seulement quand le jeu de données les autorise");
});

test("Q18-010 : le menu s'appelle « Nos produits », en tête comme en barre basse", () => {
  const menu = read("components/layout/category-menu.tsx");
  assert.match(menu, /> Nos produits <Icon/);
  assert.match(menu, /aria-label="Fermer le menu Nos produits"/);
  assert.match(read("components/layout/mobile-bottom-nav.tsx"), /label: "Nos produits"/);
});

// Accueil rendu avec une navigation inventée : « u » porte l'image choisie dans la Factory, « v » n'en a pas.
function homeUniverses({ images = true, chosen = sha(7) } = {}) {
  const cats = [
    { category_key: "u", name: "Univers choisi", parent_category_key: null, image_sha256: chosen },
    { category_key: "v", name: "Univers automatique", parent_category_key: null, image_sha256: null },
  ];
  const fams = [1, 2].map((n) => fam(n, "u")).concat([3, 4].map((n) => fam(n, "v")));
  const none = () => null;
  const Home = load("app/page.tsx", {
    ...base,
    "@/components/home/hero-carousel": { HeroCarousel: none },
    "@/components/home/rail-arrows": { RailArrows: none },
    "@/components/catalog/catalog-card": { CardPrice: none, CatalogCards: none, catalogCardData: () => ({}) },
    "@/components/content/sections": { PageSections: none },
    "@/lib/site-content/source": { getEditorialSet: async () => null },
    "@/lib/site-content/metadata": { editorialMetadata: () => ({}) },
    "@/lib/site-catalog/page": { catalogForPage: async () => ({ categories: cats, families: fams, meta: { data_label: "DEMO", payload_sha256: "x" } }) },
    "@/lib/site-shop/source": { getShopSettings: async () => ({ noveltyDays: 60, noveltyCount: 24 }) },
    "@/lib/site-catalog/clock": { serverNowUtc: () => "2026-12-19T12:00:00Z" },
    "@/lib/site-catalog/listing-price": { familyPrice: none, familyUnpriced: none },
    "@/lib/site-catalog/media-policy": { imagesAllowed: () => images },
    "@/lib/site-catalog/basis": { catalogBasis: () => "HT" },
    "@/lib/site-catalog/merchandising": { isPromoNow: () => false, novelFamilies: () => [] },
  }).default;
  return Home().then((tree) => {
    const html = renderToStaticMarkup(tree);
    return Object.fromEntries([...html.matchAll(/<a href="\/categorie\/([a-z]+)" class="universe-cell"[\s\S]*?<\/a>/g)].map((m) => [m[1], { html: m[0], shas: [...m[0].matchAll(/data-sha="([^"]*)"/g)].map((s) => s[1]) }]));
  });
}

test("A3 image de rubrique : « Nos univers » montre l'image choisie dans la Factory, seule ; sans choix, les vignettes de produits", async () => {
  const cells = await homeUniverses();
  assert.deepEqual(cells.u.shas, [sha(7)]);
  assert.match(cells.u.html, /class="universe-thumbs chosen" aria-hidden="true"/);
  assert.deepEqual(cells.v.shas, [sha(3), sha(4)]);
  assert.match(cells.v.html, /class="universe-thumbs" aria-hidden="true"/);
  assert.match(read("components/home/home.css"), /\.mag-home \.universe-thumbs\.chosen \{ grid-template-columns: minmax\(0, 1fr\); \}/, "l'image seule prend la largeur de la case");
});

test("A3 image de rubrique : photos non montrables, ni image choisie ni vignettes ; choix vide = automatique", async () => {
  const hidden = await homeUniverses({ images: false });
  assert.deepEqual([hidden.u.shas, hidden.v.shas], [[], []]);
  assert.deepEqual((await homeUniverses({ chosen: null })).u.shas, [sha(1), sha(2)]);
});

// Q18-001 — préparation : une ancienne référence portée en caractéristique doit rester trouvable par la recherche (références inventées).
const { searchFamilies } = load("components/site/catalog-views.ts");
const ancienne = (n, value) => ({ ...fam(n, "a"), characteristics: [{ label: "Ancienne référence", value }] });
const avecVariante = { ...fam(30, "a"), items: [{ public_item_key: "x", characteristics: [{ label: "Ancienne référence", value: "ZZ-4512" }] }] };
const stock = { ...catalog, families: [ancienne(20, "OLD-778"), avecVariante, ancienne(40, "PI-120")], resolveItem: () => ({ kind: "ABSENT" }) };
const trouve = (q) => searchFamilies(stock, q).map((f) => f.slug);

test("Q18-001 : l'ancienne référence d'une famille ou d'une variante, portée en caractéristique, est trouvée, sans égard à la casse", () => {
  assert.deepEqual(trouve("OLD-778"), ["famille-20"]);
  assert.deepEqual(trouve("old-778"), ["famille-20"]);
  assert.deepEqual(trouve("zz-4512"), ["famille-30"]);
});

test("Q18-001 : une ancienne référence de la forme « PI-120 » est trouvée en caractéristique quand aucun article publié ne la porte, au mot exact", () => {
  assert.deepEqual(trouve("PI-120"), ["famille-40"]);
  assert.deepEqual(trouve(" pi-120 "), ["famille-40"]);
  assert.deepEqual(trouve("PI-12"), [], "un début de référence n'est pas la référence");
});

test("Q18-001 : « PI 120 » et « PI120 » valent « PI-120 », et la ponctuation qui suit la référence ne la cache pas", () => {
  assert.deepEqual(trouve("PI 120"), ["famille-40"]);
  assert.deepEqual(trouve("PI120"), ["famille-40"]);
  const ecrite = (value) => searchFamilies({ ...stock, families: [ancienne(41, value)] }, "PI-120").length;
  assert.deepEqual(["PI-120.", "PI 120", "(PI120), ancien"].map(ecrite), [1, 1, 1]);
  assert.deepEqual(["PI-1200", "PI-120-B", "PI-120.5", "API-120"].map(ecrite), [0, 0, 0, 0]);
});

test("Q18-001 : la ponctuation qui termine la saisie est ignorée, sans changer la priorité de l'article publié", () => {
  assert.deepEqual(["PI-120.", "PI 120 ;", "PI120, "].map(trouve), [["famille-40"], ["famille-40"], ["famille-40"]]);
  const publie = fam(50, "a");
  assert.deepEqual(searchFamilies({ ...stock, resolveItem: () => ({ kind: "PUBLISHED", family: publie }) }, "PI-120.").map((f) => f.slug), ["famille-50"]);
});

test("Q18-001 : collision — la référence d'un article publié garde la main sur la même ancienne référence en caractéristique (question ouverte)", () => {
  const publie = fam(50, "a");
  const resolveItem = () => ({ kind: "PUBLISHED", family: publie });
  assert.deepEqual(searchFamilies({ ...stock, resolveItem }, "PI-120").map((f) => f.slug), ["famille-50"]);
});

// Recette rc.3, 390 px : le titre d'une carte promotion était posé sur le dessin, l'image débordant de sa case.
test("carte promotion : l'image reste dans sa case, la grille a une ligne et une colonne bornées", () => {
  const regle = read("components/home/home.css").match(/^\.mag-home \.deal-photo \{[^}]*\}/m)[0];
  assert.match(regle, /grid-template-rows: minmax\(0, 1fr\)/);
  assert.match(regle, /grid-template-columns: minmax\(0, 1fr\)/);
});

// Produits très consultés : la saisie d'une dimension ou d'un nom à trait d'union ne doit pas dépendre de l'écriture du catalogue (noms inventés).
const nomme = (n, name) => ({ ...fam(n, "a"), name, slug: `produit-${n}`, characteristics: [] });
const rayon = { ...catalog, families: [nomme(60, "Table inventée 183×76 cm"), nomme(61, "Table inventée 183x76cm pliante"), nomme(62, "Mange debout inventé"), nomme(63, "Mange-debout d'essai 80 cm"), nomme(64, "Table inventée 76 × 183")], resolveItem: () => ({ kind: "ABSENT" }) };
const cherche = (q) => searchFamilies(rayon, q).map((f) => f.slug.slice(8));

test("recherche : une dimension est trouvée qu'elle s'écrive 183×76, 183x76, 183 x 76 ou 183*76", () => {
  for (const q of ["183×76", "183x76", "183 x 76", "183 X 76", "183*76", "table 183 × 76 cm"]) assert.deepEqual(cherche(q), ["60", "61"], q);
});

test("recherche : « mange-debout » et « mange debout » trouvent les mêmes produits", () => {
  for (const q of ["mange debout", "mange-debout", "Mange-Debout"]) assert.deepEqual(cherche(q), ["62", "63"], q);
});

test("recherche : « 183 76 », « 183cm x 76cm » et « 183 cm x 76 cm » trouvent la même dimension, l'unité collée ou non", () => {
  for (const q of ["183cm x 76cm", "183 cm x 76 cm", "183 cm × 76 cm", "183x76cm", "table 183cm x 76cm"]) assert.deepEqual(cherche(q), ["60", "61"], q);
  assert.deepEqual(cherche("183 76").filter((n) => n !== "64"), ["60", "61"], "sans signe, l'ordre des deux nombres n'est pas exigé");
});

test("recherche : apostrophe droite ou typographique, « 80cm » ou « 80 cm », « Ø80 » ou « Ø 80 » (noms inventés)", () => {
  const rayon2 = { ...rayon, families: [nomme(70, "Grille d’exposition inventée"), nomme(71, "Mange debout inventé Ø 80cm"), nomme(72, "Borne inventée 80 cm")] };
  const q = (saisie) => searchFamilies(rayon2, saisie).map((f) => f.slug.slice(8));
  for (const saisie of ["grille d'exposition", "grille d’exposition"]) assert.deepEqual(q(saisie), ["70"], saisie);
  for (const saisie of ["80 cm", "80cm"]) assert.deepEqual(q(saisie), ["71", "72"], saisie);
  for (const saisie of ["mange debout ø80", "mange debout ø 80", "mange debout 80"]) assert.deepEqual(q(saisie), ["71"], saisie);
});

test("recherche : « m2 » et « m3 » écrits sans exposant ne sont pas pris pour des mètres (noms inventés)", () => {
  const rayon3 = { ...rayon, families: [nomme(80, "Abri inventé 3x2 m2"), nomme(81, "Bac inventé 2x5 m3"), nomme(82, "Aire inventée 70 m2")] };
  const q = (saisie) => searchFamilies(rayon3, saisie).map((f) => f.slug.slice(8));
  assert.deepEqual(q("abri 3x2 m2"), ["80"]);
  assert.deepEqual(q("3x22"), []);
  assert.deepEqual(q("m3"), ["81"]);
  assert.deepEqual(q("2x53"), []);
  assert.deepEqual(q("70 m2"), ["82"]);
  assert.deepEqual(q("m2"), ["80", "82"]);
});

// Recette rc.5, 390 px : le guillemet fermant passait seul à la ligne.
test("recherche : les guillemets du titre restent collés au mot cherché (espaces insécables)", () => {
  assert.match(read("app/recherche/page.tsx"), /Résultats pour «&nbsp;<span data-testid="search-term">\{q\}<\/span>&nbsp;»/);
});
