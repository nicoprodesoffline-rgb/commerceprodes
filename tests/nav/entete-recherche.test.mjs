// En-tête : la recherche lit l'adresse (useSearchParams) et garde sa frontière Suspense. Tant qu'elle n'est pas révélée, sa case doit être réservée,
// sinon l'en-tête grandit sous les yeux (50 px à 375 px) et, sur ordinateur, les gestes glissent dans la colonne du milieu.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = path.resolve(import.meta.dirname, "../..");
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

test("en-tête : avant la révélation de la recherche, sa case est réservée, vide, cachée et sans champ", () => {
  const nothing = () => null;
  const { SiteHeader } = load("components/layout/site-header.tsx", {
    "next/link": ({ children, ...props }) => React.createElement("a", props, children),
    "next/image": ({ priority, ...props }) => React.createElement("img", props),
    "@/components/layout/category-menu": { CategoryMenu: nothing },
    "@/components/layout/header-actions": { HeaderActions: () => React.createElement("div", { className: "site-head-actions" }), HeaderCompaction: nothing },
    "@/components/layout/utility-bar": { UtilityBar: nothing },
    "@/components/layout/live-search": { LiveSearch: () => { throw new Promise(() => undefined); } },
  });
  const html = renderToStaticMarkup(React.createElement(SiteHeader, { categories: [] }));
  const at = html.indexOf('data-testid="search-placeholder"');
  assert.ok(at > 0, "case réservée rendue");
  assert.ok(at < html.indexOf('class="site-head-actions"'), "à la place de la recherche, avant les gestes");
  assert.match(html, /<div class="site-search invisible" aria-hidden="true" data-testid="search-placeholder"><\/div>/);
  assert.doesNotMatch(html, /<(input|form|button|label)/, "aucun faux champ");
});
