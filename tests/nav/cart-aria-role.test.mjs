// T3 (V5.2) : axe « aria-allowed-role » (minor) sur /panier, relevé par la QA au PC (VERDICT_V5.md:167, axe-panier.json : nœud « article »).
// Une ligne du panier est un élément de liste (role="listitem") ; ARIA n'autorise pas ce rôle sur <article>. La ligne garde son rôle et change de balise.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function load(file, stubs) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    const localRequire = (name) => {
      if (name in stubs) return stubs[name];
      if (name.startsWith("@/")) {
        const base = path.join(root, name.slice(2));
        const found = [`${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f));
        if (!found) throw new Error(`module introuvable : ${name}`);
        return read(found);
      }
      return require(name);
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  }
  return read(path.join(root, file));
}
function nodes(tree, predicate) {
  const found = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node.type === "function") { if (predicate(node)) found.push(node); return visit(node.type(node.props)); }
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
}
const react = { ...React, useEffect() {}, useMemo: (f) => f(), useCallback: (f) => f, useRef: (current) => ({ current }), useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}] };
const line = (key, coloris) => ({ public_item_key: key, variant_axes: { coloris }, quantity: 1, family_name: "Banc inventé", family_slug: "banc-invente", axes: [{ label: "Coloris", value: coloris }] });

// Rôles qu'ARIA in HTML autorise sur <article> : listitem n'en fait pas partie.
const ARTICLE_ALLOWED = new Set(["application", "document", "feed", "main", "none", "presentation", "region"]);

test("panier : chaque ligne est un élément de liste dans une liste, sur une balise qui autorise ce rôle (axe aria-allowed-role)", () => {
  const S = load("components/cart/cart-summary.tsx", { react, "next/link": "a" });
  for (const editable of [true, false]) {
    const tree = S.CartLines({ lines: [line("PI-00000000A", "rouge"), line("PI-00000000B", "vert")], preview: null, loading: false, editable, onQuantity() {}, onRemove() {} });
    const list = nodes(tree, (n) => n.props?.role === "list");
    assert.equal(list.length, 1, "une seule liste de lignes");
    const items = nodes(list[0], (n) => n.props?.["data-testid"] === "cart-line");
    assert.equal(items.length, 2, "une ligne de panier par article");
    for (const it of items) {
      assert.equal(it.props.role, "listitem", "la ligne reste un élément de liste");
      assert.equal(typeof it.type, "string");
      assert.ok(it.type !== "article" || ARTICLE_ALLOWED.has(it.props.role), `rôle « ${it.props.role} » interdit sur <${it.type}>`);
    }
  }
});
