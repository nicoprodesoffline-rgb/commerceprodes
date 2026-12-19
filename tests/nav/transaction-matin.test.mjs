// Écarts de la recette visuelle sur PC (pose du matin, EC 14/12) : (a) récapitulatif lisible sans texte collé, (b) total partiel du panier et du tiroir
// cohérent avec le récapitulatif, venu de l'aperçu, (c) mention du rendez-vous publié sur le panier, (d) liens de phrase de /devis à 24 px au moins.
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
const stubs = { "next/link": ({ children, href, className }) => React.createElement("a", { href, className }, children) };
const { CartLines, pricedTotalWithBasis } = load("components/cart/cart-summary.tsx", stubs);
const { TaxTotals } = load("components/cart/tax-totals.tsx", stubs);
// textContent : les balises retirées, sans aucune espace ajoutée (ce que lit un outil, et ce qui colle si le DOM n'a pas d'espace).
const textContent = (html) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&nbsp;| | /g, " ");

const draft = (key, name, coloris) => ({ public_item_key: key, variant_axes: { coloris }, quantity: 4, family_name: name, family_slug: "banc-rivage", axes: [{ label: "Coloris", value: coloris }] });
const priced = (key, unit, total, quantity) => ({ public_item_key: key, variant_axes: {}, quantity, accepted: true, error_codes: [], superseded_by: {}, selection: { rate_id: "R", unit_amount: unit, currency: "EUR", tax_basis_or_status: "HT", valid_until_utc: null, quantity }, line_total: total });
const quote = (key) => ({ public_item_key: key, variant_axes: {}, quantity: 1, accepted: false, error_codes: ["QUOTE_ONLY"], superseded_by: {}, selection: null, line_total: null });
const KEYS = ["PI-00000000A", "PI-00000000B", "PI-00000000C", "PI-00000000D"];
const lines = [draft(KEYS[0], "Banc Rivage", "Vert"), draft(KEYS[1], "Banc Rivage", "Gris"), draft(KEYS[2], "Abri Exemple", "Bleu"), draft(KEYS[3], "Abri Exemple", "Rouge")];
// Aperçu PARTIEL tel que le serveur le rend : total_amount null, line_total sur les lignes acceptées (validate.ts).
const partial = { accepted: false, outcome: "PARTIAL", currency: null, total_amount: null, catalogue_sequence: 1, lines: [priced(KEYS[0], "210.00", "840.00", 4), priced(KEYS[1], "12.05", "36.15", 3), quote(KEYS[2]), quote(KEYS[3])] };
const commerce = { ready: true, sequence: 1, tax_rate: "20.00", delivery: { label: "Livraison sur rendez-vous", amount_ht: "45.00" }, payment: {}, privacy: { version: "m1", text: "x" }, cgv_version: "c1" };

test("(a) récapitulatif : nom et variante, total de ligne et prix unitaire séparés par une vraie espace (jamais « Banc RivageColoris », « 840,00 € HT210,00 € »)", () => {
  const html = renderToStaticMarkup(React.createElement(CartLines, { lines, preview: { ...partial, lines: partial.lines.map((l) => ({ ...l })) }, loading: false, editable: false }));
  const t = textContent(html);
  assert.doesNotMatch(t, /RivageColoris|ExempleColoris/, t);
  assert.doesNotMatch(t, /€( HT)?\d/, t);
  assert.match(t, /Banc Rivage Coloris : Vert/);
});

test("(b) panier partiel : le total des lignes chiffrées est celui de l'aperçu (somme des line_total renvoyés), avec sa base, égal au récapitulatif", () => {
  const html = renderToStaticMarkup(React.createElement(CartLines, { lines, preview: partial, loading: false, editable: false }));
  const total = textContent(html.match(/data-testid="cart-total"[^>]*>([^<]*)</)[1]);
  assert.equal(total, "876,15 € HT");
  assert.match(textContent(html), /Total des lignes chiffrées \(2 sur 4\)/);
  assert.equal(pricedTotalWithBasis(partial).replace(/ /g, " "), "876,15 € HT");
  const recap = textContent(renderToStaticMarkup(React.createElement(TaxTotals, { preview: partial, commerce })));
  assert.match(recap, /876,15 €/, "même montant au récapitulatif");
  // Jamais un montant sans aperçu : vérification en cours, aperçu absent, aucune ligne chiffrée.
  assert.equal(pricedTotalWithBasis({ ...partial, lines: [quote(KEYS[2])] }), null);
});

test("(c) récapitulatif du panier : « Livraison incluse », sans rappel de l'option sur rendez-vous (Q18-036) ; « Total des articles HT » et « Total TTC »", () => {
  const cart = textContent(renderToStaticMarkup(React.createElement(TaxTotals, { preview: partial, commerce, appointmentHint: true })));
  assert.match(cart, /Livraison\s*incluse/);
  assert.doesNotMatch(cart, /sur rendez-vous|45,00|\(lignes\)|toutes taxes comprises/);
  assert.match(cart, /Total des articles HT\s*876,15/);
  assert.doesNotMatch(cart, /Total hors taxes/, "ce libellé désigne ailleurs le HT livraison comprise : jamais ici");
  assert.match(cart, /Total TTC\s*[\d\s]+,\d\d\s€ TTC/);
  const htLines = [priced(KEYS[0], "210.00", "840.00", 4)];
  const ht = textContent(renderToStaticMarkup(React.createElement(CartLines, { lines: lines.slice(0, 1), preview: { ...partial, accepted: true, lines: htLines }, loading: false, editable: false })));
  assert.doesNotMatch(ht, /Montants hors taxes|Total des lignes/, "panier tout HT : la phrase rayée et « des lignes » ont disparu");
  assert.match(ht, /Total\s*840,00\s€ HT/);
  const order = textContent(renderToStaticMarkup(React.createElement(TaxTotals, { preview: partial, commerce })));
  assert.doesNotMatch(order, /sur rendez-vous : \+/);
  const chosen = textContent(renderToStaticMarkup(React.createElement(TaxTotals, { preview: partial, commerce, option: "rendez_vous", appointmentHint: true })));
  assert.match(chosen, /Livraison sur rendez-vous\s*45,00 € HT/);
  assert.doesNotMatch(chosen, /\(sur rendez-vous/);
});

test("(d) /devis : les liens de phrase vers le contact portent la classe de cible 24 px, définie dans la feuille du lot", () => {
  const css = readFileSync(path.join(root, "components/checkout/transaction.css"), "utf8");
  assert.match(css, /\.tx \.inline-target\s*\{[^}]*display:\s*inline-block[^}]*min-height:\s*24px[^}]*line-height:\s*24px/);
  // P2-2 PARCOURS : le lien de phrase restant de /devis (conseiller ; intro et « besoin sans article » retirés par Q18-031), et aucun autre lien vers /contact sans la classe.
  for (const [file, labels] of [["components/checkout/quote-flow.tsx", []], ["app/devis/page.tsx", ["Écrivez-nous"]]]) {
    const src = readFileSync(path.join(root, file), "utf8");
    for (const label of labels) assert.match(src, new RegExp(`<Link href="/contact" className="[^"]*\\binline-target\\b[^"]*">${label}</Link>`), `${file} : ${label}`);
    // Lien de phrase = souligné dans le texte (les liens-boutons comme « Nous contacter → », .v4-text-link à 44 px, n'en sont pas).
    assert.doesNotMatch(src, /<Link href="\/contact" className="(?![^"]*\binline-target\b)[^"]*\bunderline\b[^"]*">/, `${file} : lien de phrase vers le contact sans .inline-target`);
  }
});

test("(a) garde : la page /commande enveloppe le flux de commande dans .tx (feuille du lot importée par la page)", async () => {
  const src = readFileSync(path.join(root, "app/commande/page.tsx"), "utf8");
  assert.match(src, /import "@\/components\/checkout\/transaction\.css";/);
  const { default: OrderPage } = load("app/commande/page.tsx", {
    ...stubs,
    "@/components/checkout/transaction.css": {},
    "@/components/checkout/checkout-flow": { CheckoutFlow: () => React.createElement("form", { "data-flow": "order" }) },
    "@/lib/site-accounts/book": { accountBookEnabled: () => false },
    "@/components/checkout/closed-notice": { ClosedNotice: () => null, onlineRequestClosed: () => false },
    "@/components/layout/maintenance-banner": { MaintenanceClosed: () => null },
    "@/lib/site-shop/source": { getShopSettings: async () => ({ maintenance: { active: false, message: "" } }) },
    "@/components/layout/breadcrumbs": { Breadcrumbs: () => null },
  });
  const html = renderToStaticMarkup(await OrderPage());
  assert.match(html, /<div class="tx"><form data-flow="order"><\/form><\/div>/);
});

test("(b) défense : une ligne acceptée SANS line_total (le serveur en pose toujours un) → « — » partout, jamais quantité × prix", () => {
  const broken = { ...partial, lines: [partial.lines[0], { ...partial.lines[1], line_total: null }, ...partial.lines.slice(2)] };
  assert.equal(pricedTotalWithBasis(broken), null);
  const cart = renderToStaticMarkup(React.createElement(CartLines, { lines, preview: broken, loading: false, editable: false }));
  assert.equal(textContent(cart.match(/data-testid="cart-total"[^>]*>([^<]*)</)[1]), "—");
  const recap = renderToStaticMarkup(React.createElement(TaxTotals, { preview: broken, commerce }));
  assert.equal(textContent(recap.match(/data-testid="total-ht-lines"[^>]*>([^<]*)</)[1]), "—");
});

test("P2-1 PARCOURS : bases mêlées → le montant du récapitulatif, sans aucune base affirmée (ni HT, ni « non précisée ») ; « — » seulement si un line_total manque", () => {
  const mixed = { ...partial, lines: [partial.lines[0], { ...partial.lines[1], selection: { ...partial.lines[1].selection, tax_basis_or_status: "UNQUALIFIED" } }, ...partial.lines.slice(2)] };
  assert.equal(pricedTotalWithBasis(mixed).replace(/\u00a0/g, " "), "876,15 €");
  const cart = renderToStaticMarkup(React.createElement(CartLines, { lines, preview: mixed, loading: false, editable: false }));
  const shown = textContent(cart.match(/data-testid="cart-total"[^>]*>([^<]*)</)[1]);
  assert.equal(shown, "876,15 €");
  assert.doesNotMatch(shown, /\bHT\b|TTC|non précisée|inconnue/);
  const recap = textContent(renderToStaticMarkup(React.createElement(TaxTotals, { preview: mixed, commerce })));
  assert.match(recap, /876,15 € \(base non précisée\)/, "même montant au récapitulatif");
});
