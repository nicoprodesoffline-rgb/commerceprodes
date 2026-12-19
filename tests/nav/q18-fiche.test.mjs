// Retours Q18-016, 017, 023, 024, 025 et 053 : actions de la fiche près des caractéristiques, sélection compacte, comparateur plus lisible, unité du palier.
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
function load(file, stubs = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("require", "module", "exports", code)((name) => {
    if (name in stubs) return stubs[name];
    if (name === "./variant-choice.ts") return load("lib/site-catalog/variant-choice.ts", stubs);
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
const classOf = (html, tag) => (new RegExp(`<${tag}[^>]*class="([^"]*)"`).exec(html) ?? [])[1] ?? "";

test("Q18-016 : « Fiche produit », un bouton encadré avec son icône, cible de 44 px", () => {
  const { PdfDownload } = load("components/product/pdf-download.tsx");
  const html = renderToStaticMarkup(React.createElement(PdfDownload, { familyKey: "PF-INVENTE", layout: {} }));
  assert.match(html, />Fiche produit<\/a>/);
  assert.doesNotMatch(html, /Fiche PDF/);
  assert.match(html, /<svg aria-hidden="true"/);
  assert.match(classOf(html, "a"), /min-h-\[44px\]/);
  assert.match(classOf(html, "a"), /\bborder\b/);
});

test("Q18-017 et 024 : « Ma sélection » et « Comparer » en boutons encadrés de 44 px ; l'état actif se voit et se dit", () => {
  const buttons = (lists) => load("components/site/list-buttons.tsx", {
    react: still,
    "@/components/site/local-list": {
      KEYS: { wishlist: "w", compare: "c" }, LIMITS: { w: 50, c: 4 },
      useLocalList: (key) => lists[key] ?? [], useCompareSlots: () => (lists.c ?? []).map((slug) => ({ id: slug, slug })), toggleInList: () => "added",
    },
  });
  for (const [name, off, on] of [["WishlistButton", "Ma sélection", "Dans ma sélection"], ["CompareButton", "Comparer", "Comparé"]]) {
    const draw = (lists) => renderToStaticMarkup(React.createElement(buttons(lists)[name], { slug: "banc-invente", name: "Banc inventé", variant: "action" }));
    const idle = draw({}), active = draw({ w: ["banc-invente"], c: ["banc-invente"] });
    assert.match(classOf(idle, "button"), /min-h-\[44px\]/);
    assert.match(classOf(idle, "button"), /\bborder\b/);
    assert.match(idle, /aria-pressed="false"/);
    assert.ok(idle.includes(`>${off}<`));
    assert.match(active, /aria-pressed="true"/);
    assert.ok(active.includes(`>${on}<`));
    assert.notEqual(classOf(idle, "button"), classOf(active, "button"));
  }
});

test("Q18-016 et 017 : les trois actions sont groupées sous l'encadré d'achat, juste avant les caractéristiques, plus dans l'intro", () => {
  const page = read("app/famille/[slug]/page.tsx");
  const group = page.slice(page.indexOf("sheetActions={"), page.indexOf("delivery={delivery"));
  for (const part of [/<PdfDownload /, /<WishlistButton [^>]*variant="action"/, /<CompareButton [^>]*variant="action"/]) assert.match(group, part);
  const intro = page.slice(page.indexOf("actions={"), page.indexOf("sheetActions={"));
  assert.doesNotMatch(intro, /<PdfDownload|<WishlistButton|<CompareButton/);
  const box = read("components/product/family-buy-box.tsx");
  const at = box.indexOf('data-testid="sheet-actions"');
  assert.ok(at > box.indexOf('data-testid="purchase-box"'), "après l'encadré d'achat");
});

test("Q18-023 : « Ma sélection » compacte — deux colonnes sur téléphone, quatre ou cinq sur ordinateur, image entière et basse", () => {
  const views = read("components/site/selection-views.tsx");
  const wishlist = views.slice(views.indexOf("export function WishlistView"), views.indexOf("type SlotQuote"));
  assert.match(wishlist, /grid-cols-2 [^"]*md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5/);
  assert.match(wishlist, /h-\[120px\] w-full [^"]*object-contain/);
  assert.match(wishlist, /<CompareButton [^>]*variant="action"/);
});

test("Q18-053 : le seuil du prochain palier dit son unité ; un conditionnement est nommé, son seuil n'est pas converti", () => {
  assert.match(read("components/product/family-buy-box.tsx"), /Prochain palier : \{nextTierFrom\(nextTier\.quantity_min, pack\)\} - /);
});

test("Q18-025 : le comparateur reçoit le résumé publié (jamais inventé) et montre les caractéristiques en plus lisible", () => {
  const { familyItems } = load("lib/site-catalog/family-lookup.ts");
  const item = { public_item_key: "PI-1", variant_axes: {}, public_media_refs: [] };
  const family = { slug: "banc-invente", name: "Banc inventé", description_short: " Assise en lattes. ", image_main_sha256: "", axes: [], items: [item], characteristics: [] };
  const project = { rowsOf: () => [], drawnOf: () => ({}), schema: [], openingKey: undefined };
  assert.equal(familyItems(family, project).summary, "Assise en lattes.");
  assert.equal("summary" in familyItems({ ...family, description_short: "  " }, project), false, "sans résumé publié : rien");
  const views = read("components/site/selection-views.tsx");
  const column = views.slice(views.indexOf("export function CompareColumn"), views.indexOf("export function CompareView"));
  assert.match(column, /data-testid="compare-summary"/);
  assert.match(column, /text-sm`\} data-testid="compare-spec"/);
  assert.match(column, /\(showSummary \? 1 : 0\)/);
});
