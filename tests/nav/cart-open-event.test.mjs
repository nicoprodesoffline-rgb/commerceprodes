// Ouvrir le tiroir sans ajout (barre basse, lot ATELIER) : un événement dédié, jamais l'événement d'ajout. Aucun serveur.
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
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        const found = [`${base}.ts`, `${base}.tsx`, base].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
        if (found && found.endsWith(".json")) return JSON.parse(fs.readFileSync(found, "utf8"));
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
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
}
const byTestId = (tree, id) => nodes(tree, (n) => n.props?.["data-testid"] === id);

test("CART_OPEN_EVENT ouvre le tiroir ordinaire (« Mon panier », sans rappel d'accessoires) et retient le déclencheur ; openCartDrawer l'émet", () => {
  const values = [];
  let cursor = 0;
  const effects = [];
  const react = { ...React, useEffect: (f) => effects.push(f), useRef: (current) => { const i = cursor++; if (!(i in values)) values[i] = { current }; return values[i]; }, useState(initial) {
    const i = cursor++;
    if (!(i in values)) values[i] = typeof initial === "function" ? initial() : initial;
    return [values[i], (next) => { values[i] = typeof next === "function" ? next(values[i]) : next; }];
  } };
  const listeners = new Map();
  const before = globalThis.window;
  globalThis.window = {
    addEventListener: (t, f) => listeners.set(t, [...(listeners.get(t) ?? []), f]),
    removeEventListener: (t, f) => listeners.set(t, (listeners.get(t) ?? []).filter((g) => g !== f)),
    dispatchEvent: (e) => { for (const f of listeners.get(e.type) ?? []) f(e); return true; },
  };
  globalThis.CustomEvent ??= class extends Event { constructor(t, o) { super(t); this.detail = o?.detail; } };
  try {
    const mod = load("components/cart/cart-drawer.tsx", {
      react, "next/link": "a", "next/navigation": { usePathname: () => "/" },
      "@/components/cart/cart-provider": { CART_ADDED_EVENT: "prodes:cart-added", CartCount: () => null, MAX_QUANTITY: 1000000, useCart: () => ({}) },
      "@/components/cart/use-cart-preview": { quoteAllowed: () => false, useCartPreview: () => ({ state: { kind: "empty" }, lines: [], stale: false, refresh() {} }) },
      "@/components/cart/use-line-images": { useLineImages: () => ({}) },
      "@/components/site/media-image": { MediaImage: () => null },
    });
    assert.equal(typeof mod.CART_OPEN_EVENT, "string");
    assert.notEqual(mod.CART_OPEN_EVENT, "prodes:cart-added", "distinct de l'ajout");
    const render = () => { cursor = 0; effects.length = 0; const t = mod.CartDrawerButton(); for (const f of effects.splice(0)) f(); return t; };
    let tree = render();
    const dialog = () => nodes(tree, (n) => n.type === "dialog")[0];
    assert.equal(dialog().props.children, false, "fermé au départ");
    const opener = { isConnected: true };
    mod.openCartDrawer(opener);
    tree = render();
    const body = dialog().props.children;
    assert.ok(body, "ouvert");
    assert.equal(body.type.name, "DrawerBody", "le tiroir ordinaire, pas le rappel d'accessoires");
    assert.equal(values.find((v) => v && typeof v === "object" && "current" in v && v.current === opener)?.current, opener, "le focus reviendra au déclencheur");
  } finally {
    globalThis.window = before;
  }
});
