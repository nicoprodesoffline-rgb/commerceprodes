// Studio F (spec 01 UX-C06, recette R05) : ouverture depuis carte et index, aperçu non modal, prix seulement par l'aperçu serveur, fiche ouverte sur l'article
// et la quantité, famille à accessoires sans ajout partiel, demande fermée. Rendu serveur avec bouchons réseau / panier : aucun serveur.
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
const calls = { preview: 0 };
const stubs = {
  "next/link": ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
  "next/navigation": { useRouter: () => ({ push() {} }) },
  "@/components/site/media-image": { MediaImage: () => React.createElement("img") },
  "@/components/site/list-buttons": { WishlistButton: () => React.createElement("button", null, "sel"), CompareButton: () => React.createElement("button", null, "cmp") },
  "@/components/cart/cart-provider": { MAX_QUANTITY: 1_000_000, useCart: () => ({ add() {} }) },
  "@/components/cart/use-cart-preview": { quoteAllowed: () => true },
  "@/components/checkout/quote-draft": { startQuote: () => true },
  "@/components/site/api": { previewCart: async () => { calls.preview += 1; return { status: 503, json: null, network: false }; } },
  "@/components/site/use-families": { useFamilyItems: () => ({ status: "loading" }) },
  "@/lib/site-catalog/color-swatch": swatch,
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
const { StudioBody } = load("components/catalog/studio.tsx");
const { StudioOpen, StudioContext } = load("components/catalog/studio-open.tsx");

const row = (tier, amount, min, max, selected = true, codes = []) => ({ tier_quantity: tier, selected, error_codes: codes, rate_id: selected ? `r${tier}` : null, unit_amount: selected ? amount : null, currency: "EUR", tax_basis_or_status: "HT", quantity_min: min, quantity_max: max });
const item = (key, axes, rows) => ({ public_item_key: key, variant_axes: axes, axes: Object.entries(axes).map(([label, value]) => ({ label, value })), image_sha256: null, own_image_sha256: null, rows });
const family = (items, schema, opening) => ({ slug: "banc-rivage", name: "Banc Rivage", image_sha256: null, schema, opening_key: opening, delivery_delay: null, items });
const COLORIS = { axis: "coloris", label: "Coloris", values: ["Noir", "Gris"] };
const target = { slug: "banc-rivage", name: "Banc Rivage", category: "Bancs" };
const render = (fam, quoteClosed = false) => renderToStaticMarkup(React.createElement(StudioBody, { family: fam, target, quoteClosed }));

test("ouverture : modèle d'ouverture du serveur, référence exacte, fiche sur l'article ET la quantité (R05, « palier 5 puis fiche qte=5 »)", () => {
  const fam = family([item("PI-000000AAA", { coloris: "Noir" }, [row(1, "12.00", 1, 9)]), item("PI-000000BBB", { coloris: "Gris" }, [row(5, "11.00", 5, 9), row(10, "9.00", 10, null)])], [COLORIS], "PI-000000BBB");
  const out = render(fam);
  assert.match(out, /<h2>Banc Rivage<\/h2>/);
  assert.match(out, /data-testid="studio-ref">Réf\. /);
  assert.match(out, /href="\/famille\/banc-rivage\?article=PI-000000BBB&amp;quantite=5"[^>]*data-testid="studio-fiche"/, "variante d'ouverture et son minimum (5) transmis à la fiche");
  assert.match(out, /Quantité \(min\. 5\)/);
  assert.match(out, /data-testid="studio-price"[^>]*>Vérification…</, "avant la réponse du serveur : jamais un tarif (ni 0, ni palier lu localement)");
  assert.doesNotMatch(out, /data-testid="studio-total"/);
  assert.match(out, /aria-label="Prix selon la quantité"/, "paliers compacts");
  assert.match(out, /data-testid="studio-add"[^>]*>Ajouter au panier</);
  assert.match(out, /data-testid="studio-quote"[^>]*>Demander un devis</);
});

test("famille à accessoires : « N accessoires du produit », aucun pré-coché, configurer et devis passent par la fiche ; aucun ajout partiel", () => {
  const TYPE = { axis: "type", label: "Type", values: ["Produit", "Accessoire"] };
  const ACC = { axis: "accessoire", label: "Accessoire", values: ["Fixation", "rv-none"] };
  const fam = family([
    item("PI-000000AAA", { type: "Produit", coloris: "Noir", accessoire: "rv-none" }, [row(1, "120.00", 1, null)]),
    item("PI-000000CCC", { type: "Accessoire", coloris: "rv-none", accessoire: "Fixation" }, [row(1, "8.00", 1, null)]),
  ], [TYPE, COLORIS, ACC], "PI-000000AAA");
  const out = render(fam);
  assert.match(out, /data-testid="studio-accessories"[^]*1 accessoire du produit/);
  assert.match(out, /aucun pré-coché/);
  assert.doesNotMatch(out, /data-testid="studio-add"/, "pas d'ajout du produit seul depuis le studio");
  assert.match(out, /href="\/famille\/banc-rivage\?article=PI-000000AAA&amp;quantite=1" class="cx-action red">Configurer l&#x27;ensemble/);
  assert.match(out, /1 modèle</, "l'accessoire n'est pas un modèle du produit");
});

test("demande en ligne fermée : « Nous contacter » au lieu du devis ; l'ajout reste soumis au serveur", () => {
  const fam = family([item("PI-000000AAA", { coloris: "Noir" }, [row(1, "12.00", 1, null)])], [COLORIS], "PI-000000AAA");
  const out = render(fam, true);
  assert.match(out, /href="\/contact" class="cx-action">Nous contacter/);
  assert.doesNotMatch(out, /data-testid="studio-quote"/);
});

test("lien d'ouverture : hors zone de studio, la fiche ; dans la zone, aria-expanded dit la carte ouverte (état « selected »)", () => {
  const link = (ctx) => renderToStaticMarkup(React.createElement(StudioContext.Provider, { value: ctx }, React.createElement(StudioOpen, { target, className: "cx-action icon", label: "Aperçu d'achat : Banc Rivage" }, "→")));
  const bare = link(null);
  assert.match(bare, /href="\/famille\/banc-rivage"/);
  assert.doesNotMatch(bare, /aria-expanded/);
  assert.match(link({ current: null, open() {} }), /aria-expanded="false"/);
  const open = link({ current: target, open() {} });
  assert.match(open, /aria-expanded="true"/);
  assert.match(open, /aria-controls="studio-panel"/);
  const css = fs.readFileSync(path.join(root, "components/catalog/catalog.css"), "utf8");
  assert.match(css, /\.cx-card:has\(\[data-studio-open\]\[aria-expanded="true"\]\) \.cx-img \{ box-shadow: inset 0 0 0 2px/);
});

test("règles du studio dans le code : prix par l'aperçu serveur seulement, réponse périmée ignorée, Échap ferme, panneau non modal sous l'en-tête réel", () => {
  const source = fs.readFileSync(path.join(root, "components/catalog/studio.tsx"), "utf8");
  assert.match(source, /previewCart\(\[\{ public_item_key: item\.public_item_key, variant_axes: item\.variant_axes, quantity \}\], ctrl\.signal\)/);
  assert.match(source, /if \(ctrl\.signal\.aborted\) return;/);
  assert.doesNotMatch(source, /unit_amount\) \*|\* Number\(|parseFloat/, "aucun calcul de prix dans le navigateur");
  assert.match(source, /e\.key === "Escape"/);
  assert.doesNotMatch(source, /<dialog|aria-modal/, "aperçu non modal");
  assert.match(source, /\.site-header/);
  for (const file of ["app/categorie/[key]/page.tsx", "app/recherche/page.tsx", "components/catalog/collection-listing.tsx"]) {
    assert.match(fs.readFileSync(path.join(root, file), "utf8"), /<StudioArea quoteClosed=\{onlineRequestClosed\(\)\}>/, file);
  }
  assert.equal(calls.preview, 0, "le rendu serveur n'appelle pas l'aperçu");
});
