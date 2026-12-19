// Q18-003 / Q18-014 : la maxime de la ligne du haut et le bloc légal des mentions légales viennent des réglages de la boutique. Valeurs inventées.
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

const link = ({ children, ...props }) => React.createElement("a", props, children);
const { DEFAULT_SHOP } = load("lib/site-shop/settings.ts", {});

function utility(tagline) {
  const { UtilityBar } = load("components/layout/utility-bar.tsx", {
    "next/link": link,
    "@/lib/site-accounts/config": { accountsEnabled: () => false },
    "@/components/layout/announcement": { AnnouncementBanner: () => null },
  });
  return renderToStaticMarkup(React.createElement(UtilityBar, { shop: { ...DEFAULT_SHOP, tagline } }));
}

test("Q18-003 : la ligne du haut dit la maxime réglée, sinon la phrase par défaut ; texte littéral, entier au survol", () => {
  assert.match(utility(""), /<span class="site-tagline" title="Au service de tous, partout en France">Au service de tous, partout en France<\/span>/);
  assert.match(utility("Maxime <i>d'essai</i>"), />Maxime &lt;i&gt;d&#x27;essai&lt;\/i&gt;<\/span>/);
  assert.doesNotMatch(utility("Maxime d'essai"), /partout en France/);
  assert.match(fs.readFileSync(path.join(root, "app/globals.css"), "utf8"), /\.site-tagline \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; \}/);
});

async function legalPage({ legalNotice, edited = null }) {
  const { default: Page } = load("app/mentions-legales/page.tsx", {
    "@/components/layout/breadcrumbs": { Breadcrumbs: () => null },
    "@/components/content/published-page": { publishedAt: async () => edited, EditablePage: () => React.createElement("article", null, "Page publiée") },
    "@/lib/site-shop/source": { getShopSettings: async () => ({ ...DEFAULT_SHOP, legalNotice }) },
  });
  return renderToStaticMarkup(await Page());
}

test("Q18-014 : le bloc légal s'ajoute aux mentions légales quand il est réglé — lignes conservées, jamais de HTML ; sinon rien", async () => {
  const notice = "Société d'essai\n<b>00000</b> Ville-Essai";
  for (const edited of [null, { slug: "/mentions-legales" }]) {
    const html = await legalPage({ legalNotice: notice, edited });
    assert.match(html, /<section aria-label="Identité de l&#x27;éditeur" data-testid="legal-notice" class="[^"]*whitespace-pre-wrap[^"]*">Société d&#x27;essai\n&lt;b&gt;00000&lt;\/b&gt; Ville-Essai<\/section>/);
    assert.doesNotMatch(await legalPage({ legalNotice: "", edited }), /legal-notice/);
  }
  assert.match(await legalPage({ legalNotice: notice, edited: { slug: "/mentions-legales" } }), /Page publiée/);
});

test("Q18-014 : la page provisoire ne dit pas « n'en contient pas encore » au-dessus d'un bloc légal qu'elle montre", async () => {
  assert.match(await legalPage({ legalNotice: "" }), /Cette page n&#x27;en contient pas encore\./);
  const html = await legalPage({ legalNotice: "Société d'essai" });
  assert.match(html, /data-testid="legal-provisional"/);
  assert.doesNotMatch(html, /n&#x27;en contient pas encore/);
});
