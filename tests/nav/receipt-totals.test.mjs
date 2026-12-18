// Reçu (/recu) : mêmes totaux et mêmes libellés que la confirmation, lus dans les montants FIGÉS du reçu gardé (`amounts`, `delivery`),
// jamais recalculés depuis les lignes. Un ancien reçu sans montants figés reste affiché comme avant, sans TTC inventé. Valeurs inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "./load-ts.mjs";

const { ReceiptDetails } = load("components/checkout/receipt-details.tsx");
const text = (props) => renderToStaticMarkup(React.createElement(ReceiptDetails, props)).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const line = (over = {}) => ({ public_item_key: "PI-000000358", variant_axes: {}, quantity: 1, priced: true, unit_amount: "100.00", tax_basis_or_status: "HT", line_total: "100.00", item_label: "Banc d'essai inventé", ...over });
// Montants figés volontairement différents de ce qu'un calcul depuis les lignes donnerait : ils doivent être recopiés, jamais recalculés.
const amounts = { total_ht: "120.00", total_tva: "24.00", total_ttc: "144.00", tax_rate: "20.00", excludes_quote_lines: false };
const delivery = { option: "rendez_vous", label: "Livraison sur rendez-vous", amount_ht: "20.00", amount_tva: "4.00" };

test("reçu relu d'une commande : « Total hors taxes » (livraison comprise), TVA et « Total TTC » figés, comme la confirmation", () => {
  const out = text({ receipt: { lines: [line()], total_amount: "100.00", amounts, delivery }, isOrder: true });
  assert.match(out, /Total hors taxes 120,00/);
  assert.match(out, /TVA 24,00/);
  assert.match(out, /Total TTC 144,00/);
  assert.match(out, /Livraison sur rendez-vous : 20,00/);
  assert.match(out, /Total des lignes 100,00/, "le total des lignes ne se lit jamais comme le total à payer");
});

test("lignes sur devis exclues : la mention de la confirmation est reprise", () => {
  const out = text({ receipt: { lines: [line(), line({ public_item_key: "PI-00000069X", priced: false, unit_amount: null, line_total: null })], total_amount: "100.00", amounts: { ...amounts, excludes_quote_lines: true } }, isOrder: false });
  assert.match(out, /Total TTC 144,00 € \(hors lignes sur devis\)|Total TTC 144,00\s*€\s*\(hors lignes sur devis\)/);
});

test("base non précisée sur une ligne : ni TVA ni TTC, le message de la confirmation", () => {
  const out = text({ receipt: { lines: [line({ tax_basis_or_status: "UNQUALIFIED" })], total_amount: "100.00", amounts }, isOrder: true });
  assert.doesNotMatch(out, /Total TTC/);
  assert.match(out, /ne précisent pas s'ils sont hors taxes/);
});

test("ancien reçu sans montants figés : « Total … € HT » comme avant, aucun TTC inventé", () => {
  const out = text({ receipt: { lines: [line()], total_amount: "100.00" }, isOrder: true });
  assert.doesNotMatch(out, /TTC/);
  assert.doesNotMatch(out, /TVA/);
  assert.match(out, /Total 100,00/);
});

test("confirmation (montants déjà affichés au-dessus) : pas de doublon dans le détail", () => {
  const out = text({ receipt: { lines: [line()], total_amount: "100.00", amounts, delivery }, isOrder: true, hideTotal: true });
  assert.doesNotMatch(out, /Total TTC/);
  assert.match(out, /Total des lignes 100,00/);
});
