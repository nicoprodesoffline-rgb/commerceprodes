// Q18-047 : la confirmation et le reçu montrent le NOM du produit acheté, figé dans le reçu au moment de la demande (`item_label`),
// pas seulement « Modèle unique » ou l'intitulé de variante. Un ancien reçu sans nom figé reste affiché comme avant, sans rien inventer.
// Valeurs inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "./load-ts.mjs";

const { ReceiptDetails } = load("components/checkout/receipt-details.tsx");
const text = (receipt, isOrder = true) => renderToStaticMarkup(React.createElement(ReceiptDetails, { receipt, isOrder })).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const line = (over) => ({ public_item_key: "PI-000000358", variant_axes: {}, quantity: 1, priced: true, unit_amount: "347.00", tax_basis_or_status: "HT", line_total: "347.00", ...over });

test("commande : chaque ligne porte le nom du produit figé au moment de la commande ; l'en-tête dit « Article »", () => {
  const out = text({ lines: [
    line({ item_label: "Banc d'essai inventé" }),
    line({ public_item_key: "PI-00000069X", variant_axes: { coloris: "bleu" }, item_label: "Table d'essai inventée — bleu" }),
  ], total_amount: "694.00" });
  assert.match(out, /Banc d'essai inventé/);
  assert.match(out, /Table d'essai inventée — bleu/);
  assert.match(out, /Article/);
  assert.doesNotMatch(out, /Modèle unique/, "jamais « Modèle unique » à la place du nom");
  assert.doesNotMatch(out, /Variante/);
});

test("devis : même règle (le nom figé), lot rappelé sous le nom", () => {
  const out = text({ lines: [line({ item_label: "Corbeille d'essai inventée", lot: { bought: 10, free: 5 }, priced: false, unit_amount: null, line_total: null })] }, false);
  assert.match(out, /Corbeille d'essai inventée/);
  assert.match(out, /10 achetés/);
});

test("ancien reçu sans nom figé : affiché comme avant (variante ou « Modèle unique »), aucun nom inventé", () => {
  const out = text({ lines: [line({}), line({ public_item_key: "PI-00000069X", variant_axes: { coloris: "bleu" } })], total_amount: "694.00" });
  assert.match(out, /Variante/);
  assert.match(out, /Modèle unique/);
  assert.match(out, /Coloris : Bleu/i);
});

test("reçu mêlé (une ligne sans nom figé) : la ligne sans nom garde sa variante, jamais un nom d'une autre ligne", () => {
  const out = text({ lines: [line({ item_label: "Banc d'essai inventé" }), line({ public_item_key: "PI-00000069X", variant_axes: { coloris: "bleu" } })], total_amount: "694.00" });
  assert.match(out, /Article/);
  assert.equal(out.match(/Banc d'essai inventé/g).length, 1);
  assert.match(out, /Coloris : Bleu|coloris : bleu/i);
});
