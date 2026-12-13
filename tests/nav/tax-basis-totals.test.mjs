// Base fiscale non déclarée HT (03 UX-C15, décision EC du 13/12, audit B07) : aucune TVA ni aucun TTC affichés ; le total des lignes avec sa base réelle et une phrase qui
// le dit. Exemple inventé : un banc à 100,00 « base non précisée ». Le calcul serveur n'est pas en cause ici (DF-0580). Aucun serveur.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "./load-ts.mjs";

const { TaxTotals, allPricedHt } = load("components/cart/tax-totals.tsx");
const commerce = { ready: true, sequence: 1, tax_rate: "20.00", delivery: { label: "Livraison sur rendez-vous", amount_ht: "20.00" }, payment: {}, privacy: { version: "m1", text: "x" }, cgv_version: "c1" };
// Comme le serveur (validate.ts) : une ligne acceptée porte toujours line_total = prix unitaire × quantité, en centimes entiers (fixture corrigée, accord EC du 14/12).
const lineTotal = (unit, quantity) => { const [e, c] = unit.split("."); const cents = (BigInt(e) * 100n + BigInt(c)) * BigInt(quantity); return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`; };
const line = (basis, quantity = 1, unit = "100.00") => ({ public_item_key: "PI-000000CHJ", variant_axes: {}, quantity, accepted: true, error_codes: [], superseded_by: {}, selection: { rate_id: "R-1", unit_amount: unit, currency: "EUR", tax_basis_or_status: basis, valid_until_utc: null }, line_total: lineTotal(unit, quantity) });
const quote = { public_item_key: "PI-000000CHK", variant_axes: {}, quantity: 1, accepted: false, error_codes: ["QUOTE_ONLY"], superseded_by: {}, selection: null, line_total: null };
const render = (lines, option) => renderToStaticMarkup(React.createElement(TaxTotals, { preview: { lines }, commerce, ...(option ? { option } : {}) }));

test("banc à 100,00 base non précisée : ni TVA ni TTC, « 100,00 € (base non précisée) » et la phrase", () => {
  const html = render([line("UNQUALIFIED")]);
  assert.match(html, /data-testid="tax-totals-unqualified"/);
  assert.match(html, /100,00\s€ \(base non précisée\)/);
  assert.match(html, /la TVA et le total toutes taxes comprises ne sont pas calculés ici/);
  assert.doesNotMatch(html, /TTC|TVA \(|20,00\s€<\/dd>|120,00/, "aucun montant de TVA ni de TTC");
});

test("une seule ligne non HT suffit à masquer TVA et TTC ; la livraison sur rendez-vous reste dite en HT ; « hors lignes sur devis » reste", () => {
  const html = render([line("UNQUALIFIED"), line("HT", 2, "10.00"), quote], "rendez_vous");
  assert.match(html, /data-testid="tax-totals-unqualified"/);
  assert.doesNotMatch(html, /TTC|TVA \(/);
  assert.match(html, /120,00\s€ \(base non précisée\)/, "100,00 + 2 × 10,00, livraison à part");
  assert.match(html, /Livraison sur rendez-vous.*20,00\s€ HT/);
  assert.match(html, /Hors lignes sur devis/);
});

test("toutes les lignes chiffrées en HT : TVA et TTC inchangés", () => {
  assert.equal(allPricedHt({ lines: [line("HT"), quote] }), true);
  assert.equal(allPricedHt({ lines: [line("HT"), line("UNQUALIFIED")] }), false);
  const html = render([line("HT", 1, "100.00")]);
  assert.match(html, /data-testid="tax-totals"/);
  assert.match(html, /120,00\s€ TTC/);
});
