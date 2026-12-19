// Atlas D du catalogue V5 (spec 01 UX-C04) : univers publiés dans leur ordre, univers courant, catégories et sous-catégories visibles, image publiée
// ou fond neutre, familles de l'univers avec leur total et le lien vers la liste complète (aucune limite cachée), univers vide honnête.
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
const stubs = {
  "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
  "@/components/site/media-image": { MediaImage: ({ sha256 }) => React.createElement("img", { "data-sha": sha256 }) },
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
const { Atlas, ATLAS_FAMILIES } = load("components/catalog/atlas.tsx");

const NOW = "2026-12-13T12:00:00Z";
const cat = (category_key, name, parent_category_key = null, extra = {}) => ({ category_key, name, parent_category_key, ...extra });
const fam = (n, category) => ({ public_family_key: `PF-${String(n).padStart(9, "0")}`, slug: `famille-${n}`, name: `Famille ${n}`, primary_category_key: category, secondary_category_keys: [], image_main_sha256: "", axes: [], items: [] });
const categories = [
  cat("urbain", "Mobilier urbain", null, { intro_text: "Bancs et corbeilles.", image_sha256: "a".repeat(64) }),
  cat("bancs", "Bancs", "urbain"), cat("bancs-bois", "Bancs en bois", "bancs"), cat("corbeilles", "Corbeilles", "urbain"),
  cat("sport", "Sport"), cat("buts", "Buts", "sport"),
  cat("vide", "Univers vide"), cat("vide-enfant", "Rubrique vide", "vide"),
];
const families = [...Array.from({ length: ATLAS_FAMILIES + 2 }, (_, i) => fam(i + 1, i % 2 ? "bancs-bois" : "corbeilles")), fam(50, "buts")];
const catalog = { categories, families, c0Generation: { snapshot: null } };
const nav = buildNavigation(categories, families);
const render = (key) => renderToStaticMarkup(React.createElement(Atlas, { catalog, nav, root: nav.node(key), now: NOW, novelties: new Set() }));

test("univers publiés dans leur ordre, numérotés, l'univers courant marqué ; un univers vide n'est pas dans la liste", () => {
  const out = render("urbain");
  const roots = [...out.matchAll(/class="cx-root[^"]*"[^>]*>.*?<span>([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(roots, ["Mobilier urbain", "Sport"]);
  assert.match(out, /href="\/categorie\/urbain" class="cx-root on" aria-current="page"><small aria-hidden="true">01<\/small>/);
  assert.match(out, /<h1>Le catalogue<\/h1>/);
  assert.match(out, /<option value="sport">Sport<\/option>/, "sélecteur mobile sans script");
});

test("catégories, sous-catégories, introduction et image publiées de l'univers", () => {
  const out = render("urbain");
  assert.match(out, /href="\/categorie\/bancs" class="cx-category"><b>Bancs<\/b>/);
  assert.match(out, /href="\/categorie\/bancs-bois"><span>Bancs en bois<\/span><span class="cx-count">5<\/span><\/a>/);
  // Nombre de familles, sous-arbre compris (décision EC du 13/12 : information de l'ancienne barre latérale, à ne pas perdre).
  assert.match(out, /<b>Bancs<\/b><span class="cx-count" data-testid="atlas-category-count">5<\/span>/);
  assert.match(out, /<b>Corbeilles<\/b><span class="cx-count" data-testid="atlas-category-count">5<\/span>/);
  assert.match(out, /Bancs et corbeilles\./);
  assert.match(out, new RegExp(`data-sha="${"a".repeat(64)}"`));
  assert.doesNotMatch(render("sport"), /data-sha="a/, "sans image publiée : fond neutre, pas de photo de remplacement");
  assert.match(render("sport"), /class="cx-atlas-neutral"/);
});

test("familles : les premières, le total dit et la liste complète à un lien (aucune limite cachée)", () => {
  const out = render("urbain");
  assert.equal((out.match(/data-testid="family-card"/g) ?? []).length, ATLAS_FAMILIES);
  assert.match(out, new RegExp(`${ATLAS_FAMILIES} sur ${ATLAS_FAMILIES + 2} familles`));
  assert.match(out, new RegExp(`href="/categorie/urbain\\?produits=1"[^>]*data-testid="atlas-all">Voir les ${ATLAS_FAMILIES + 2} familles`));
  const sport = render("sport");
  assert.match(sport, /data-testid="atlas-count">1 famille</);
  assert.doesNotMatch(sport, /atlas-all/);
});

test("univers sans produit (adresse directe) : nom et message honnête, ni erreur ni lien vers une liste vide", () => {
  const out = render("vide");
  assert.match(out, /<h2 id="atlas-univers">Univers vide<\/h2>/);
  assert.match(out, /Aucun produit n&#x27;est publié dans cet univers pour le moment\./);
  assert.doesNotMatch(out, /produits=1/);
});

test("la page de rubrique montre l'atlas pour un univers, la liste pour ?produits=1 et pour toute autre rubrique", () => {
  const page = fs.readFileSync(path.join(root, "app/categorie/[key]/page.tsx"), "utf8");
  assert.match(page, /if \(cat\.parentKey === null && !productsView\) return <Atlas/);
  assert.match(page, /cat\.parentKey === null \? \{ produits: "1" \} : \{\}/, "la liste d'un univers garde produits=1 dans ses filtres et ses pages");
});
