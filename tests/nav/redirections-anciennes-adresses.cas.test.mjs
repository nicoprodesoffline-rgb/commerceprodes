// A8 12-5 — cas d'essai INVENTÉS des anciennes adresses, au format de tests/nav/redirects.test.mjs (aucune adresse réelle).
// Les numéros R identifient les cas d'essai.
// Les boucles et chaînes (R6, R7) sont refusées à la réception du document (c0v2/ts/src/content.ts, « redirects.chain »), pas ici.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";

const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.includes("/lib/site-content/") && (specifier === "./model" || specifier === "./v2")) return next(specifier + ".ts", context);
  return next(specifier, context);
} });
const { resolveRedirect } = await import("../../lib/site-content/redirects.ts");
hooks.deregister();

const base = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../c0v2/fixtures/documents/V2_CONTENT/content_ready.json"), "utf8"));
const withRedirects = (redirects) => ({ ...base, payload_sha256: `t-${Math.random()}`, redirects });
const doc = withRedirects([
  { from_path: "/boutique/banc-exemple", to_path: "/famille/banc-exemple", status: 301 },
  { from_path: "/product-category/mobilier-exemple", to_path: "/categorie/mobilier-exemple", status: 301 },
  { from_path: "/boutique/chaise-%C3%A9cole", to_path: "/famille/chaise-ecole", status: 301 },
  { from_path: "/product-tag/etiquette-exemple", to_path: "/recherche?q=exemple", status: 301 },
]);

test("R1, R2 : une ancienne fiche et une ancienne rubrique mènent à leur cible en un saut", () => {
  assert.deepEqual(resolveRedirect(doc, "/boutique/banc-exemple"), { to: "/famille/banc-exemple", status: 301 });
  assert.deepEqual(resolveRedirect(doc, "/product-category/mobilier-exemple"), { to: "/categorie/mobilier-exemple", status: 301 });
});

test("R3 : la barre finale ne change rien", () => {
  assert.deepEqual(resolveRedirect(doc, "/boutique/banc-exemple/"), { to: "/famille/banc-exemple", status: 301 });
});

test("R4 : un produit inconnu n'est pas redirigé, en particulier pas vers l'accueil", () => {
  assert.equal(resolveRedirect(doc, "/boutique/produit-inexistant"), null);
});

test("R5 : une ancienne étiquette peut mener à une recherche locale", () => {
  assert.deepEqual(resolveRedirect(doc, "/product-tag/etiquette-exemple"), { to: "/recherche?q=exemple", status: 301 });
});

test("R9 : une vraie page du site n'est jamais redirigée", () => {
  const trap = withRedirects([{ from_path: "/devis", to_path: "/faq", status: 301 }]);
  assert.equal(resolveRedirect(trap, "/devis"), null);
});

test("R12 : comparaison exacte, les majuscules ne correspondent pas (comportement actuel, à accepter ou non)", () => {
  assert.equal(resolveRedirect(doc, "/Boutique/Banc-Exemple"), null);
});

test("R13 : l'accent doit être sous la même forme que dans le relevé", () => {
  assert.deepEqual(resolveRedirect(doc, "/boutique/chaise-%C3%A9cole"), { to: "/famille/chaise-ecole", status: 301 });
  assert.equal(resolveRedirect(doc, "/boutique/chaise-école"), null);
});

test("R15 : sans contenu actif, aucune redirection et aucune erreur", () => {
  assert.equal(resolveRedirect(null, "/boutique/banc-exemple"), null);
});
