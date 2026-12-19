// B12 (audit de câblage 05, Factory 1dffef9d) : les blocs des pages éditoriales gardent leur contenu publié. Le hero montre l'image publiée du bloc ;
// la grille de catégories prend le média publié de la rubrique (jamais la photo d'une famille) ; une référence absente retire sa seule case ou carte.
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
const seen = [];
const stubs = {
  "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
  "@/components/site/media-image": { MediaImage: ({ sha256 }) => React.createElement("img", { "data-sha": sha256 }) },
  "@/components/home/category-grid": { CategoryGrid: ({ categories }) => { seen.push(categories); return React.createElement("ul", null, categories.map((c) => React.createElement("li", { key: c.key, "data-key": c.key }, c.name))); } },
  "@/components/home/family-card": { FamilyCard: ({ data }) => React.createElement("li", { "data-slug": data.slug }, data.name) },
  "@/components/site/carousel-row": { CarouselRow: ({ children }) => React.createElement("ul", null, children) },
  "@/lib/site-catalog/listing-price": { familyPrice: () => null, familyUnpriced: () => "QUOTE_ONLY" },
  "@/lib/site-catalog/clock": { serverNowUtc: () => "2026-12-13T12:00:00Z" },
};
function load(file) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
    const localRequire = (name) => {
      if (Object.hasOwn(stubs, name)) return stubs[name];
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
const { HeroSection, CategoryGridSection, FamilyCarouselSection } = load("components/content/sections.tsx");
const key = (n) => `PF-${String(n).padStart(9, "0")}`;
const categories = [{ category_key: "bancs", name: "Bancs", parent_category_key: null, image_sha256: "c".repeat(64) }, { category_key: "tables", name: "Tables", parent_category_key: null }];
const families = [1, 2].map((n) => ({ public_family_key: key(n), slug: `f${n}`, name: `Famille ${n}`, primary_category_key: n === 1 ? "bancs" : "tables", secondary_category_keys: [], image_main_sha256: "f".repeat(64), items: [] }));
const catalog = { categories, families, familiesInCategory: () => [] };
// La navigation est construite par catalog-views (navigationOf) sur ce catalogue.
assert.ok(buildNavigation(categories, families).node("bancs"));

test("hero d'une page : l'image publiée du bloc est montrée ; sans image, rien d'emprunté", () => {
  const withImage = renderToStaticMarkup(React.createElement(HeroSection, { data: { title: "Titre", imageSha: "a".repeat(64) }, first: true }));
  assert.match(withImage, new RegExp(`data-sha="${"a".repeat(64)}"`));
  const without = renderToStaticMarkup(React.createElement(HeroSection, { data: { title: "Titre" }, first: true }));
  assert.doesNotMatch(without, /<img/);
});

test("grille de catégories : média publié de la rubrique (ou rien), jamais la photo d'une famille ; une rubrique absente retire sa seule case", () => {
  seen.length = 0;
  const out = renderToStaticMarkup(React.createElement(CategoryGridSection, { data: { title: "Univers", categories: ["bancs", "inconnue", "tables"] }, catalog }));
  assert.deepEqual([...out.matchAll(/data-key="([a-z]+)"/g)].map((m) => m[1]), ["bancs", "tables"]);
  assert.deepEqual(seen[0].map((c) => c.imageSha), ["c".repeat(64), null]);
  assert.equal(renderToStaticMarkup(React.createElement(CategoryGridSection, { data: { categories: ["inconnue"] }, catalog })), "");
});

test("carrousel de familles : une famille absente retire sa seule carte, le bloc reste ; vide, rien", () => {
  const out = renderToStaticMarkup(React.createElement(FamilyCarouselSection, { data: { title: "Rail", families: [key(9), key(2), key(1)] }, catalog }));
  assert.deepEqual([...out.matchAll(/data-slug="(f\d)"/g)].map((m) => m[1]), ["f2", "f1"]);
  assert.equal(renderToStaticMarkup(React.createElement(FamilyCarouselSection, { data: { families: [key(9)] }, catalog })), "");
});
