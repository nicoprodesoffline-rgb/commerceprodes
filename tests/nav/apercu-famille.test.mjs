// Q18-062 — aperçu d'un produit non créé : la forme lue par la fiche, puis la fiche elle-même en mode aperçu (rendu statique). Valeurs inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const calls = [];
function loader(stubs) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022, resolveJsonModule: true, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    const localRequire = (name) => {
      if (name in stubs) return stubs[name];
      if (name.endsWith(".css")) return {};
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        const found = [base, `${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
        if (found === undefined) throw new Error(`module introuvable : ${name}`);
        return found.endsWith(".json") ? JSON.parse(fs.readFileSync(found, "utf8")) : read(found);
      }
      return require(name);
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  }
  return (file) => read(path.join(root, file));
}

const load = loader({
  "next/link": { __esModule: true, default: ({ href, children, ...p }) => React.createElement("a", { href, ...p }, children) },
  "next/navigation": { useRouter: () => ({ push() {} }) },
  "@/components/cart/cart-provider": { MAX_QUANTITY: 999999, useCart: () => ({ add() { calls.push("add"); }, lines: [] }) },
  "@/components/site/api": { previewCart: async () => { calls.push("previewCart"); return {}; } },
  "@/components/site/use-opening-metrics": { useOpeningMetrics: (_e, keys) => { if (keys.length) calls.push("metric"); } },
});

const A = "a".repeat(64), B = "b".repeat(64);
const article = (type, accessoire, taille, extra = {}) => ({ variant_axes: { type, accessoire, taille }, media_refs: [], characteristics: [], ...extra });
const doc = {
  contract_version: "site_content_preview_family.v1",
  family: {
    name: "Banc inventé", description_short: "Résumé inventé", description_long: "Résumé inventé\n\nSuite inventée", image_main_sha256: A,
    axes: [{ axis_key: "type", label: "Type" }, { axis_key: "accessoire", label: "Accessoire" }, { axis_key: "taille", label: "Taille" }],
    category_path: ["Rubrique inventée", "Sous-rubrique inventée"],
    characteristics: [{ label: "Matière", value: "Acier" }, { label: "Pastille", value: "Rouge" }], delivery_delay: "3 semaines",
    documents: [{ label: "Notice inventée", kind: "NOTICE" }],
    items: [
      article("Produit", "rv-none", "Petit", { media_refs: [A] }),
      article("Produit", "rv-none", "Grand", { media_refs: [A, B], characteristics: [{ label: "Matière", value: "Bois" }] }),
      article("Accessoire", "Housse inventée", "rv-none", { media_refs: [B] }),
    ],
  },
  media: [{ sha256: A, mime: "image/webp", size: 10 }, { sha256: B, mime: "image/webp", size: 11 }],
};

test("Q18-062 : le document devient les données de la fiche, clés locales, sans prix ni libellé réservé", () => {
  const { familyPreview, previewMedia } = load("lib/site-preview/family.ts");
  const v = familyPreview(doc);
  assert.deepEqual(v.items.map((i) => i.public_item_key), ["apercu-1", "apercu-2", "apercu-3"]);
  assert.ok(v.items.every((i) => i.rows.length === 0));
  assert.equal(v.openingKey, "apercu-1");
  assert.deepEqual(v.items[1].characteristics, [{ label: "Matière", value: "Bois" }]);
  assert.deepEqual(v.items[0].characteristics, [{ label: "Matière", value: "Acier" }]);
  assert.equal(v.longText, "Suite inventée");
  assert.deepEqual(v.images.map((g) => g.sha256), [A, B]);
  assert.deepEqual(previewMedia({ contract_version: "site_content_preview.v2", media: doc.media }), [], "un aperçu de page n'ouvre aucune image");
});

test("Q18-062 : la fiche en aperçu montre variantes, textes et accessoires ; ni prix, ni référence, ni bouton d'achat, ni appel au serveur", () => {
  const { FamilyPreview } = load("app/apercu/[id]/family-preview.tsx");
  calls.length = 0;
  const html = renderToStaticMarkup(React.createElement(FamilyPreview, { id: "f".repeat(32), doc }));
  for (const shown of ["produit non publié", "Banc inventé", "Résumé inventé", "Petit", "Grand", "Housse inventée", "Sous-rubrique inventée", "Délai de livraison : 3 semaines", "Caractéristiques"]) assert.ok(html.includes(shown), shown);
  for (const hidden of ["apercu-", "Réf.", "€", "Quantité", "Ajouter au panier", "Demander un devis", "Prix", "Fiche produit", "ld+json", "/famille/", "Commander uniquement"]) assert.equal(html.includes(hidden), false, hidden);
  assert.ok(html.includes(`/apercu/${"f".repeat(32)}/media/${A}`), "images servies par l'adresse de l'aperçu");
  assert.equal(/(src|href)="\/media\//.test(html), false, "aucune image par l'adresse publique");
  assert.deepEqual(calls, []);
});

test("Q18-062 : route d'image — seulement une empreinte citée par l'aperçu vivant, type du document, jamais en cache", async () => {
  const { servePreviewMedia } = load("lib/site-preview/media.ts");
  const bytes = Buffer.from(JSON.stringify(doc));
  const pool = (alive) => ({ async query(sql) {
    if (/site_content_preview/.test(sql)) return { rows: alive ? [{ content_bytes: bytes }] : [] };
    return { rows: [{ bytes: Buffer.from("octets") }] };
  } });
  const id = "0".repeat(32);
  const ok = await servePreviewMedia(pool(true), id, A);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/webp");
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.equal((await servePreviewMedia(pool(true), id, "c".repeat(64))).status, 404);
  assert.equal((await servePreviewMedia(pool(false), id, A)).status, 404);
});

test("Q18-062 : depuis le lecteur C0 (objets sans prototype), tout ce qui part vers le navigateur est un objet ordinaire", () => {
  const { familyPreview } = load("lib/site-preview/family.ts");
  const { parseBytes } = load("c0/ts/src/jsonc.ts");
  const parsed = parseBytes(new TextEncoder().encode(JSON.stringify(doc)), 1 << 20);
  assert.equal(Object.getPrototypeOf(parsed), null, "le lecteur C0 rend bien des objets sans prototype");
  const walk = (value, at) => {
    if (value === null || typeof value !== "object") return;
    if (!Array.isArray(value)) assert.equal(Object.getPrototypeOf(value)?.constructor?.name, "Object", at);
    for (const [k, v] of Object.entries(value)) walk(v, `${at}.${k}`);
  };
  walk(familyPreview(parsed), "vue");
});

test("Q18-062 : chaque document accepté des jeux communs s'affiche (forme du contrat = forme lue par la fiche)", () => {
  const dir = path.join(root, "c0v2/fixtures");
  const { cases } = JSON.parse(fs.readFileSync(path.join(dir, "VERDICTS.json"), "utf8"));
  const accepted = Object.entries(cases).filter(([name, c]) => name.startsWith("V2_FAMILY_PREVIEW.") && c.accepted).map(([name]) => name.split(".")[1]);
  assert.ok(accepted.length >= 4, `${accepted.length} documents acceptés`);
  const { FamilyPreview } = load("app/apercu/[id]/family-preview.tsx");
  const { parseBytes } = load("c0/ts/src/jsonc.ts");
  for (const name of accepted) {
    const document = parseBytes(new Uint8Array(fs.readFileSync(path.join(dir, `documents/V2_FAMILY_PREVIEW/content_${name}.json`))), 1 << 20);
    const html = renderToStaticMarkup(React.createElement(FamilyPreview, { id: "e".repeat(32), doc: document }));
    assert.ok(html.includes("produit non publié"), name);
    assert.equal(/€|Ajouter au panier|apercu-\d/.test(html), false, name);
  }
});

test("Q18-062 à 390 px : l'état d'un accessoire est sous son nom et ne se coupe pas au milieu d'un mot", () => {
  const { AccessoryPicker } = load("components/product/accessory-picker.tsx");
  const html = renderToStaticMarkup(React.createElement(AccessoryPicker, {
    accessories: [{ key: "apercu-1", name: "Housse inventée", image_sha256: null, rows: [], state: "unavailable" }],
    picked: {}, onPick() {}, onQuantity() {}, lineOf: () => null, minimumOf: () => 1, apercu: { mediaBase: "/apercu/x/media" },
  }));
  const state = /<span class="([^"]*)" data-testid="accessory-state">Temporairement indisponible<\/span>/.exec(html);
  assert.ok(state, "l'état est rendu à part");
  assert.ok(state[1].includes("block") && state[1].includes("[overflow-wrap:normal]"), state[1]);
  assert.match(html, /<b [^>]*>Housse inventée<\/b><span/, "dans la même colonne que le nom");
});
