// A3 éditeur (ORAL-073/101/102) : ce que la Factory saisit pour une page à adresse fixe (titre de référencement, description, adresse canonique)
// doit être servi, comme sur l'accueil, /livraison et /p/<adresse>. Sans page publiée : le titre du site, inchangé.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);

function compile(file, stubs) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  // Tout import non nommé est vide : seules les métadonnées sont lues ici, aucune page n'est rendue.
  new Function("require", "module", "exports", code)((name) => stubs[name] ?? (name.startsWith("@/") || name.endsWith(".css") ? {} : require(name)), module, module.exports);
  return module.exports;
}

const { editorialMetadata } = compile("lib/site-content/metadata.ts", {});

async function metadataOf(route, published) {
  const shared = compile("components/content/published-page.tsx", {
    "@/lib/site-content/metadata": { editorialMetadata },
    "@/lib/site-content/source": { getEditorialSet: async () => ({ pages: published }) },
  });
  const page = compile(`app${route}/page.tsx`, { "@/components/content/published-page": shared });
  return page.generateMetadata();
}

// Valeurs inventées.
const ROUTES = [
  ["/faq", "Questions fréquentes", undefined],
  ["/contact", "Nous contacter", undefined],
  ["/mentions-legales", "Mentions légales", { index: false, follow: false }],
  ["/conditions-generales-de-vente", "Conditions générales de vente", { index: false, follow: false }],
  ["/confidentialite", "Politique de confidentialité", { index: false, follow: false }],
  ["/gamme-pro-intens", "Gamme PRO-INTENS®", undefined],
];

for (const [route, title, robots] of ROUTES) {
  test(`${route} : sans page publiée, le titre du site et rien d'autre`, async () => {
    assert.deepEqual(await metadataOf(route, []), { title, ...(robots ? { robots } : {}) });
  });

  test(`${route} : la page publiée donne titre, description et canonique ; la directive aux moteurs ne change pas`, async () => {
    process.env.SITE_PUBLIC_ORIGIN = "https://essai.example";
    try {
      const published = [{ slug: route, title: "Titre d'essai", seo_title: "Titre de référencement d'essai", seo_description: "Description d'essai", canonical: route, sections: [] }];
      assert.deepEqual(await metadataOf(route, published), {
        title: "Titre de référencement d'essai",
        description: "Description d'essai",
        alternates: { canonical: `https://essai.example${route}` },
        ...(robots ? { robots } : {}),
      });
    } finally {
      delete process.env.SITE_PUBLIC_ORIGIN;
    }
  });
}
