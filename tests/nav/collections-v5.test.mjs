// Collections du catalogue V5 (spec 01 UX-C05 §5.5, B14) : la gamme PRO-INTENS vient de own_range publié (jamais du nom d'une catégorie), et toute
// collection se pagine comme les autres listes, sans coupe cachée.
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
const stubs = {
  "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
  "@/components/site/media-image": { MediaImage: () => React.createElement("img") },
  "@/components/site/list-buttons": { WishlistButton: () => React.createElement("button", null, "sel"), CompareButton: () => React.createElement("button", null, "cmp") },
  "@/lib/site-catalog/color-swatch": swatch,
  // Le studio (client : panier, réseau) est testé à part ; ici, sa zone laisse passer les résultats rendus au serveur.
  "@/components/catalog/studio": { StudioArea: ({ children }) => React.createElement(React.Fragment, null, children) },
  "@/components/checkout/closed-notice": { onlineRequestClosed: () => false },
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
const { CollectionListing } = load("components/catalog/collection-listing.tsx");

const fam = (n) => ({ public_family_key: `PF-${String(n).padStart(9, "0")}`, slug: `famille-${n}`, name: `Famille ${n}`, primary_category_key: "tables", secondary_category_keys: [], image_main_sha256: "", axes: [], items: [], own_range: true });
const families = Array.from({ length: 30 }, (_, i) => fam(i + 1));
const catalog = { categories: [{ category_key: "tables", name: "Tables", parent_category_key: null }], families, c0Generation: { snapshot: null } };
const render = (sp) => renderToStaticMarkup(React.createElement(CollectionListing, { catalog, base: families, action: "/gamme-pro-intens", sp, now: "2026-12-13T12:00:00Z", novelties: new Set(), formId: "f", label: "Gamme", noun: "dans la gamme", empty: null }));

test("collection : total dit, 24 familles par page, toutes les pages accessibles (aucune coupe à 48 ni ailleurs)", () => {
  const first = render({});
  assert.match(first, /30 familles dans la gamme\./);
  assert.equal((first.match(/data-testid="family-card"/g) ?? []).length, 24);
  assert.match(first, /href="\/gamme-pro-intens\?page=2"/);
  const second = render({ page: "2" });
  assert.equal((second.match(/data-testid="family-card"/g) ?? []).length, 6);
  assert.match(render({ vue: "liste" }), /data-testid="catalog-index"/);
});

test("gamme PRO-INTENS : own_range publié seulement, jamais le nom d'une catégorie ; plus de coupe à 48", () => {
  const page = fs.readFileSync(path.join(root, "app/gamme-pro-intens/page.tsx"), "utf8");
  assert.match(page, /catalog\.families\.filter\(\(f\) => f\.own_range === true\)/);
  assert.doesNotMatch(page, /pro\[\\s-\]\?intens|findNode|\.slice\(0, 48\)/);
  assert.match(page, /Aucun produit de la gamme n&apos;est publié pour le moment\./);
  const code = page.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""); // les commentaires disent ce qui n'est PAS repris
  assert.doesNotMatch(code, /10 ans|garantie|prochainement|bientôt/i, "aucune garantie générale (C7), aucune promesse de date");
});
