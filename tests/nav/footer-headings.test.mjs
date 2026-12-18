// A4 (V5.2) — axe heading-order (moderate) sur la fiche : une fiche sans accessoires ni produits liés n'a qu'un h1, puis venaient les h3 du pied.
// Les trois titres du pied passent en h2, même rendu : le style de `.site-footer h3` est porté tel quel par `.site-footer h2`.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = path.resolve(import.meta.dirname, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const require = createRequire(import.meta.url);

function load(file, stubs) {
  const cache = new Map();
  function moduleAt(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
    } }).outputText;
    function localRequire(name) {
      if (Object.hasOwn(stubs, name)) return stubs[name];
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        return moduleAt([base, `${base}.ts`, `${base}.tsx`].find((candidate) => fs.existsSync(candidate)));
      }
      return require(name);
    }
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  }
  return moduleAt(path.join(root, file));
}

const stubs = {
  "next/link": ({ children, ...props }) => React.createElement("a", props, children),
  "next/image": ({ priority, ...props }) => React.createElement("img", props),
  "next/navigation": { usePathname: () => "/" },
};

test("pied : les trois titres de colonne sont des h2, aucun h3 (rendu serveur)", () => {
  const { SiteFooter } = load("components/layout/footer.tsx", stubs);
  const html = renderToStaticMarkup(React.createElement(SiteFooter, { meta: null, basis: "NOT_DECLARED", universe: [{ slug: "page-essai", title: "Page d'essai" }] }));
  assert.deepEqual([...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]), ["Le catalogue", "Nos services", "Informations"]);
  assert.doesNotMatch(html, /<h[3-6][\s>]/, "aucun titre de niveau 3 ou plus dans le pied");
});

test("pied : le style des titres est porté par h2 avec les mêmes valeurs, plus aucune règle h3", () => {
  const css = read("app/globals.css");
  assert.match(css, /\.site-footer h2 \{ margin: 0 0 10px; font-size: 14px; font-weight: 620; line-height: 1\.25; letter-spacing: -\.015em; color: #202124; \}/);
  assert.doesNotMatch(css, /\.site-footer h3\b/);
  // Les règles globales de h2 ne touchent pas le pied : même graisse que h3 (écrasée par la règle du pied), `main h2` ne vise que le contenu.
  assert.match(css, /^h1, h2, h3 \{ font-weight: 650; \}/m);
  assert.doesNotMatch(read("app/layout.tsx").match(/<main[\s\S]*?<\/main>/)?.[0] ?? "", /SiteFooter/, "le pied est hors de <main>");
});

test("Q18-006 : le pied dit l'entrée de la gamme comme le menu, une seule fois « gamme » (libellé reçu, sans préfixe ajouté)", () => {
  const { SiteFooter } = load("components/layout/footer.tsx", stubs);
  const html = renderToStaticMarkup(React.createElement(SiteFooter, { meta: null, basis: "NOT_DECLARED", shopEntries: [{ href: "/gamme-pro-intens", label: "La gamme PRO-INTENS®" }] }));
  assert.match(html, /<a href="\/gamme-pro-intens">La gamme PRO-INTENS®<\/a>/);
  assert.doesNotMatch(html, /Gamme La gamme/);
});
