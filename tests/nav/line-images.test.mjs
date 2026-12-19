// Vignettes du panier (V5 .cx-cart-thumb, 03 UX-C15 ; EC 13/12) : image de la famille relue au serveur, fond neutre sinon, rien d'inventé.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function load(file, stubs = {}) {
  const filename = path.join(root, file);
  const code = ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  const localRequire = (name) => {
    if (name in stubs) return stubs[name];
    if (name.startsWith("@/") || name.startsWith(".")) {
      const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
      for (const ext of [".ts", ".tsx"]) { try { readFileSync(base + ext); return load(path.relative(root, base + ext), stubs); } catch {} }
    }
    return require(name);
  };
  new Function("require", "module", "exports", code)(localRequire, module, module.exports);
  return module.exports;
}
const line = (slug, key) => ({ public_item_key: key, variant_axes: { coloris: "rouge" }, quantity: 1, family_name: `Famille ${slug}`, family_slug: slug, axes: [] });
const SHA = "a".repeat(64);

test("useLineImages : une lecture par famille distincte ; image publiée par adresse ; famille absente, en chargement ou en panne → rien", () => {
  for (const [state, expected] of [
    [{ status: "ready", families: [{ slug: "banc", imageSha: SHA }, { slug: "chaise", imageSha: null }], missing: ["table"] }, { banc: SHA, chaise: null }],
    [{ status: "loading" }, {}], [{ status: "unavailable" }, {}], [{ status: "error" }, {}],
  ]) {
    const asked = [];
    const { useLineImages } = load("components/cart/use-line-images.ts", {
      react: { useMemo: (f) => f() },
      "@/components/site/use-families": { useFamilies: (slugs) => { asked.push(slugs); return state; } },
    });
    assert.deepEqual(useLineImages([line("chaise", "PI-00000000A"), line("banc", "PI-00000000B"), line("chaise", "PI-00000000C"), line("table", "PI-00000000D")]), expected);
    assert.deepEqual(asked, [["banc", "chaise", "table"]], "adresses distinctes, ordre stable");
  }
});

test("CartLines : vignette avec l'image de la famille ; famille sans image → case neutre vide, aucun visuel inventé ; sans `images` → pas de vignette", () => {
  const { CartLines } = load("components/cart/cart-summary.tsx", {
    "next/link": ({ children, href, className }) => React.createElement("a", { href, className }, children),
    "@/components/site/media-image": { MediaImage: ({ sha256 }) => React.createElement("img", { "data-sha": sha256 }) },
  });
  const lines = [line("banc", "PI-00000000A"), line("chaise", "PI-00000000B")];
  const html = renderToStaticMarkup(React.createElement(CartLines, { lines, preview: null, loading: true, editable: false, images: { banc: SHA, chaise: null } }));
  assert.equal((html.match(/class="cx-cart-thumb"/g) ?? []).length, 2);
  assert.equal((html.match(/<img /g) ?? []).length, 1);
  assert.match(html, new RegExp(`data-sha="${SHA}"`));
  assert.doesNotMatch(html, /Visuel non disponible/, "case neutre, sans texte");
  const none = renderToStaticMarkup(React.createElement(CartLines, { lines, preview: null, loading: true, editable: false }));
  assert.doesNotMatch(none, /cx-cart-thumb/);
});
