// L2 Parcours (revue visuelle « coller à la maquette », EC-Commerce 14/12 ; team/EC-COMMERCE/revue-visuelle/LOTS.md, team/QA/LECTURE_STYLES.md T-h1, C6, C10, A8, A9, A11) :
// H1 commun de 44 px sur panier, commande, sélection et comparateur ; pas-à-pas carrés et compacts, cible de 44 px gardée par padding et marge négative ;
// Réf. dans la police du texte ; récapitulatifs à plat ; tiroir : vignettes, avertissements rouges dans la ligne, « Voir le panier complet » rouge plein ;
// « Supprimer » ; commande : libellés en gras 12 px, formulaire sans encadré. Aucun montant ni aucune règle de prix ne change ici.
// Aucun serveur, aucun catalogue ; données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const source = (file) => fs.readFileSync(path.join(root, file), "utf8");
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
const text = (node) => {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (typeof node.type === "function") return text(node.type(node.props));
  return React.Children.toArray(node.props?.children).map(text).join("");
};
const byTestId = (tree, id) => nodes(tree, (n) => n.props?.["data-testid"] === id);
const cls = (n) => String(n?.props?.className ?? "");
const react = { ...React, useEffect() {}, useMemo: (f) => f(), useCallback: (f) => f, useRef: (current) => ({ current }), useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}] };

test("T-h1 : panier, commande, sélection et comparateur prennent le H1 commun (44 px, 32 px sous 760 px), plus de text-2xl qui l'écrase", () => {
  const titles = { "app/panier/page.tsx": "Votre panier", "app/commande/page.tsx": "Passer commande", "components/site/selection-views.tsx": "Ma sélection", "components/site/selection-views.tsx#2": "Comparer les produits" };
  for (const [key, title] of Object.entries(titles)) {
    const src = source(key.split("#")[0]);
    assert.match(src, new RegExp(`<h1>${title}`), `${key} : « ${title} » en <h1> nu`);
  }
  for (const file of ["app/panier/page.tsx", "app/commande/page.tsx", "components/site/selection-views.tsx"]) assert.doesNotMatch(source(file), /<h1 className=/, `${file} : aucun H1 qui écrase la règle commune`);
  const globals = source("app/globals.css");
  assert.match(globals, /main h1 \{ font-size: 44px;/, "la règle commune existe (globals.css, lot SOCLE)");
  assert.match(globals, /@media \(max-width: 760px\) \{ main h1 \{ font-size: 32px; \} \}/);
});

test("A8, C6, C10 : pas-à-pas du panier carré et compact (36 px visibles), chaque bouton garde une boîte de 44 px de haut par padding et marge négative", () => {
  const S = load("components/cart/cart-summary.tsx", { react, "next/link": "a" });
  const tree = S.QuantityStepper({ id: "q", quantity: 3, name: "Banc", detail: "Vert", onQuantity() {}, onRemove() {} });
  const group = nodes(tree, (n) => n.props?.role === "group")[0];
  assert.match(cls(group), /\bh-9\b/, "cadre visible de 36 px");
  assert.match(cls(group), /\bborder\b/);
  const [minus, plus] = [byTestId(tree, "qty-minus")[0], byTestId(tree, "qty-plus")[0]];
  for (const b of [minus, plus]) {
    assert.doesNotMatch(cls(b), /rounded/, "carré");
    assert.match(cls(b), /\bh-\[44px\]/, "boîte de 44 px (cible)");
    assert.match(cls(b), /-my-\[5px\]/, "la marge négative rend 34 px à la mise en page");
    assert.match(cls(b), /py-\[5px\]/);
    assert.match(cls(b), /bg-clip-content/, "le survol ne peint que le carré visible");
  }
  const input = nodes(tree, (n) => n.type === "input")[0];
  assert.match(cls(input), /h-\[34px\]/, "champ au ras du cadre : 34 px, jamais sous 34 (DA-02)");
  assert.doesNotMatch(cls(input), /rounded|w-20/);
});

test("P2-3 PARCOURS : − et + gardent aussi 44 px de LARGE, élargis vers l'extérieur par padding et marge négative ; le carré visible reste de 38 px (panier) et 32 px (tiroir)", () => {
  const S = load("components/cart/cart-summary.tsx", { react, "next/link": "a" });
  const tree = S.QuantityStepper({ id: "q", quantity: 3, name: "Banc", detail: "Vert", onQuantity() {}, onRemove() {} });
  const [minus, plus] = [byTestId(tree, "qty-minus")[0], byTestId(tree, "qty-plus")[0]];
  for (const b of [minus, plus]) assert.match(cls(b), /\bw-\[44px\]/, "boîte de 44 px de large");
  assert.match(cls(minus), /-ml-\[6px\]/); assert.match(cls(minus), /\bpl-\[6px\]/, "− s'élargit à gauche, hors du cadre");
  assert.match(cls(plus), /-mr-\[6px\]/); assert.match(cls(plus), /\bpr-\[6px\]/, "+ s'élargit à droite, hors du cadre");
  const d = drawerModule({ kind: "ready", preview: preview([priced(A, "10.00", "20.00")]) }, [A]).mod.DrawerBody({ onClose() {} });
  const [dm, dp] = nodes(nodes(d, (n) => n.props?.role === "group")[0], (n) => n.type === "button");
  for (const b of [dm, dp]) assert.match(cls(b), /\bw-\[44px\]/);
  assert.match(cls(dm), /-ml-\[12px\]/); assert.match(cls(dm), /\bpl-\[12px\]/);
  assert.match(cls(dp), /-mr-\[12px\]/); assert.match(cls(dp), /\bpr-\[12px\]/);
});

test("P2-1 PARCOURS : le champ de quantité s'élargit avec le nombre de chiffres (39 px au moins, 1 000 000 lisible en entier)", () => {
  const S = load("components/cart/cart-summary.tsx", { react, "next/link": "a" });
  const width = (q) => nodes(S.QuantityStepper({ id: "q", quantity: q, name: "Banc", detail: "Vert", onQuantity() {}, onRemove() {} }), (n) => n.type === "input")[0].props.style?.width;
  assert.equal(width(3), "max(39px, calc(1ch + 14px))", "une quantité courte garde la case compacte");
  assert.equal(width(1000000), "max(39px, calc(7ch + 14px))", "7 chiffres : largeur des chiffres plus les marges");
});

test("P2-2 PARCOURS : en tactile, le champ reste à 34 px dans son cadre de 36 ; la règle hors couche l'emporte sur `input { min-height: 44px }` de globals.css (spécificité 0,3,1)", () => {
  const S = load("components/cart/cart-summary.tsx", { react, "next/link": "a" });
  const input = nodes(S.QuantityStepper({ id: "q", quantity: 3, name: "Banc", detail: "Vert", onQuantity() {}, onRemove() {} }), (n) => n.type === "input")[0];
  assert.match(cls(input), /\bcx-qty-input\b/);
  assert.match(source("app/globals.css"), /@media \(pointer: coarse\) \{\n  a:not\(\.sr-only\), button, input:not\(\[type="radio"\]\):not\(\[type="checkbox"\]\):not\(\[type="hidden"\]\)/, "la règle tactile mesurée (0,3,1)");
  assert.match(source("components/checkout/transaction.css"), /\.tx \.cx-cart-qty \[role="group"\] input\.cx-qty-input \{ min-height: 34px; \}/, "spécificité 0,4,1, hors couche");
});

test("A9 et « Supprimer » : la référence est dans la police du texte ; le bouton de la ligne dit « Supprimer » et garde le nom de la ligne pour les lecteurs d'écran", () => {
  const src = source("components/cart/cart-summary.tsx");
  assert.doesNotMatch(src, /font-mono/, "aucune police à chasse fixe pour Réf.");
  assert.match(src, /<span data-key=\{l\.public_item_key\}>Réf\. \{shortRef/);
  assert.match(src, />\s*Supprimer<span className="sr-only"> \{l\.family_name\}, \{axesText\(l\.axes\)\}<\/span>/);
  assert.doesNotMatch(src, />\s*Retirer<span className="sr-only">/);
});

test("A11 : récapitulatifs à plat ; aucun encadré autour des totaux dans le panier ni dans la commande ; lignes à filets, dernière ligne en 18 px", () => {
  for (const file of ["components/cart/cart-view.tsx", "components/checkout/checkout-flow.tsx"]) {
    const src = source(file);
    assert.match(src, /<TaxTotals /);
    assert.doesNotMatch(src, /<div className="[^"]*\bborder\b[^"]*">\s*<TaxTotals /, `${file} : TaxTotals n'est plus dans un encadré`);
  }
  const css = source("components/checkout/transaction.css");
  assert.match(css, /\.tx :is\(\.cart-summary, \.checkout-summary\) \[data-testid\^="tax-totals"\] \{ border: 0; background: transparent; padding: 0; \}/);
  assert.match(css, /\.tx :is\(\.cart-summary, \.checkout-summary\) dl > div \{ padding: 9px 0; border-bottom: 1px solid var\(--color-line\); align-items: center; \}/);
  assert.match(css, /\.tx :is\(\.cart-summary, \.checkout-summary\) dl > div:last-of-type \{ font-size: 18px; \}/);
  assert.match(css, /\.tx \.checkout-summary \.cx-lines-total \{ background: transparent; padding-inline: 0; \}/, "le total des lignes de la commande n'est plus un bloc gris dans le bloc gris");
  assert.match(source("components/cart/cart-summary.tsx"), /className="cx-lines-total /);
});

// ---- Tiroir ----
const line = (key, slug, coloris, quantity = 1) => ({ public_item_key: key, variant_axes: { coloris }, quantity, family_name: `Famille ${key.slice(-1)}`, family_slug: slug, axes: [{ label: "Coloris", value: coloris }] });
const A = line("PI-00000000A", "famille-avec-image", "rouge", 2);
const B = line("PI-00000000B", "famille-sans-image", "vert", 9);
const priced = (l, unit, total) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: true, error_codes: [], superseded_by: {}, selection: { rate_id: "r1", unit_amount: unit, currency: "EUR", tax_basis_or_status: "HT", valid_until_utc: null }, line_total: total });
const refused = (l, codes, extra = {}) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: false, error_codes: codes, superseded_by: {}, selection: null, line_total: null, ...extra });
const preview = (pls) => ({ persistence: "NONE", catalogue_sequence: 9, instant_utc: "2026-12-13T00:00:00Z", accepted: pls.every((p) => p.accepted), outcome: pls.every((p) => p.accepted) ? "SELECTED" : "PARTIAL", error_codes: [], lines: pls, currency: null, total_amount: null });

function drawerModule(state, lines) {
  const images = [];
  const realPreview = load("components/cart/use-cart-preview.ts", {
    "@/components/cart/cart-provider": { useCart: () => assert.fail("hook non appelé ici") },
    "@/components/site/api": { previewCart: () => assert.fail("pas de réseau") },
  });
  const mod = load("components/cart/cart-drawer.tsx", {
    react, "next/link": "a", "next/navigation": { usePathname: () => "/" },
    "@/components/cart/cart-provider": { CART_ADDED_EVENT: "x", CartCount: () => null, MAX_QUANTITY: 1000000, useCart: () => ({ setQuantity() {}, remove() {}, add() {}, ackSequence: 9 }) },
    "@/components/cart/use-cart-preview": { ...realPreview, useCartPreview: () => ({ state, lines, stale: false, refresh() {} }) },
    "@/components/cart/use-line-images": { useLineImages: () => ({ "famille-avec-image": "a".repeat(64), "famille-sans-image": null }) },
    "@/components/site/api": { previewCart: () => assert.fail("pas de réseau") },
    "@/components/site/media-image": { MediaImage: (p) => { images.push(p.sha256); return null; } },
  });
  return { mod, images };
}

test("tiroir : une vignette par ligne (cadre neutre toujours), l'image seulement quand la famille en publie une", () => {
  const state = { kind: "ready", preview: preview([priced(A, "10.00", "20.00"), refused(B, ["PRICE_WINDOW_UNAVAILABLE"], { minimum_quantity: 10 })]) };
  const { mod, images } = drawerModule(state, [A, B]);
  const tree = mod.DrawerBody({ onClose() {} });
  const thumbs = byTestId(tree, "drawer-thumb");
  assert.equal(thumbs.length, 2, "un cadre par ligne");
  assert.deepEqual(images, ["a".repeat(64)], "une seule image : celle de la famille qui en publie une ; aucune image inventée pour l'autre");
  for (const t of thumbs) assert.equal(t.props["aria-hidden"], "true", "décorative : le nom de la ligne est dans le lien");
});

test("tiroir : avertissement de la ligne en rouge, dans le bloc du produit (sous le nom), pas sous le pas-à-pas", () => {
  const state = { kind: "ready", preview: preview([priced(A, "10.00", "20.00"), refused(B, ["PRICE_WINDOW_UNAVAILABLE"], { minimum_quantity: 10 })]) };
  const { mod } = drawerModule(state, [A, B]);
  const tree = mod.DrawerBody({ onClose() {} });
  const rows = byTestId(tree, "drawer-line");
  const problem = byTestId(rows[1], "drawer-line-problem");
  assert.equal(problem.length, 1);
  assert.match(cls(problem[0]), /\btext-signal\b/, "rouge, même pour un prix indisponible");
  const product = byTestId(rows[1], "drawer-product")[0];
  assert.equal(byTestId(product, "drawer-line-problem").length, 1, "dans le bloc du produit");
});

test("tiroir : « Voir le panier complet » en rouge plein, pleine largeur, dans le tiroir ordinaire et dans « Ajouté au panier »", () => {
  const state = { kind: "ready", preview: preview([priced(A, "10.00", "20.00")]) };
  const { mod } = drawerModule(state, [A]);
  const full = (tree) => nodes(tree, (n) => n.type === "a" && text(n) === "Voir le panier complet")[0];
  for (const tree of [mod.DrawerBody({ onClose() {} }), mod.RecallBody({ recall: { added: { text: "Banc", amount: null, image_sha256: null }, suggestions: [] }, onClose() {} })]) {
    const link = full(tree);
    assert.ok(link, "lien présent");
    assert.match(cls(link), /\bbg-brand\b/);
    assert.match(cls(link), /\btext-white\b/);
    assert.match(cls(link), /\bw-full\b/);
    assert.match(cls(link), /min-h-\[44px\]/, "cible gardée");
  }
});

test("tiroir : pas-à-pas carré et compact (34 px visibles), boutons de 44 px de haut gardés par padding et marge négative", () => {
  const state = { kind: "ready", preview: preview([priced(A, "10.00", "20.00")]) };
  const { mod } = drawerModule(state, [A]);
  const tree = mod.DrawerBody({ onClose() {} });
  const group = nodes(tree, (n) => n.props?.role === "group")[0];
  assert.match(cls(group), /h-\[34px\]/);
  const buttons = nodes(group, (n) => n.type === "button");
  assert.equal(buttons.length, 2);
  for (const b of buttons) {
    assert.doesNotMatch(cls(b), /rounded/);
    assert.match(cls(b), /h-\[44px\]/);
    assert.match(cls(b), /-my-\[6px\]/);
  }
});

test("P3 PARCOURS : dans le tiroir, la quantité n'est pas enfermée dans une case fixe de 38 px ; la case s'élargit avec le nombre (10 000 ne déborde plus sur − et +)", () => {
  const big = { ...A, quantity: 10000 };
  const { mod } = drawerModule({ kind: "ready", preview: preview([priced(big, "10.00", "100000.00")]) }, [big]);
  const group = nodes(mod.DrawerBody({ onClose() {} }), (n) => n.props?.role === "group")[0];
  const qty = nodes(group, (n) => n.type === "span" && n.props?.["aria-live"] === "polite")[0];
  assert.equal(text(qty), "10000");
  assert.doesNotMatch(cls(qty), /(^|\s)w-\[38px\]/, "plus de largeur fixe");
  assert.match(cls(qty), /\bmin-w-\[38px\]/, "38 px au moins : la case reste compacte pour une petite quantité");
  assert.match(cls(qty), /\bpx-1\b/, "marge intérieure : le nombre ne touche pas les filets");
});

test("commande : formulaire sans encadré ; libellés des champs en gras 12 px (les choix à cocher gardent leur texte)", () => {
  const css = source("components/checkout/transaction.css");
  const main = css.match(/\.tx \.checkout-main \{[^}]*\}/)?.[0] ?? "";
  assert.match(main, /border: 0/);
  assert.match(main, /padding: 0/);
  assert.doesNotMatch(css, /\.tx \.checkout-main \{ padding: 16px; \}/, "plus de marge intérieure à 390");
  assert.match(css, /\.tx \.checkout-main label\[for\] \{ font-size: 12px; font-weight: 650; color: var\(--color-ink\); \}/);
});
