// Q18-047 : la confirmation et le reçu montrent le NOM du produit acheté, figé dans le reçu au moment de la demande (`item_label`),
// pas seulement « Modèle unique » ou l'intitulé de variante. Le produit vient en premier, la référence dessous ; un ancien reçu
// sans nom figé le dit et garde référence et variante, sans rien inventer.
// Valeurs inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "./load-ts.mjs";

const { ReceiptDetails } = load("components/checkout/receipt-details.tsx");
const text = (receipt, isOrder = true) => renderToStaticMarkup(React.createElement(ReceiptDetails, { receipt, isOrder })).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const line = (over) => ({ public_item_key: "PI-000000358", variant_axes: {}, quantity: 1, priced: true, unit_amount: "347.00", tax_basis_or_status: "HT", line_total: "347.00", ...over });

test("commande : chaque ligne porte le nom du produit figé au moment de la commande ; l'en-tête dit « Produit »", () => {
  const out = text({ lines: [
    line({ item_label: "Banc d'essai inventé" }),
    line({ public_item_key: "PI-00000069X", variant_axes: { coloris: "bleu" }, item_label: "Table d'essai inventée — bleu" }),
  ], total_amount: "694.00" });
  assert.match(out, /Banc d'essai inventé/);
  assert.match(out, /Table d'essai inventée — bleu/);
  assert.match(out, /Articles de votre demande Produit Quantité Prix unitaire Total ligne/);
  assert.match(out, /Banc d'essai inventé Réf\. PI-\d{6} /, "la référence sous le nom");
  assert.doesNotMatch(out, /Modèle unique/, "jamais « Modèle unique » à la place du nom");
  assert.doesNotMatch(out, /Variante|Coloris/);
});

test("devis : même règle (le nom figé), lot rappelé sous le nom", () => {
  const out = text({ lines: [line({ item_label: "Corbeille d'essai inventée", lot: { bought: 10, free: 5 }, priced: false, unit_amount: null, line_total: null })] }, false);
  assert.match(out, /Corbeille d'essai inventée/);
  assert.match(out, /10 achetés/);
});

test("ancien reçu sans nom figé : l'absence est dite, référence et variante restent, aucun nom inventé", () => {
  const out = text({ lines: [line({}), line({ public_item_key: "PI-00000069X", variant_axes: { coloris: "bleu" } })], total_amount: "694.00" });
  assert.match(out, /Désignation non enregistrée Réf\. PI-\d{6} /);
  assert.match(out, /Désignation non enregistrée Réf\. PI-\d{6} · Coloris : Bleu/i);
  assert.doesNotMatch(out, /Modèle unique/);
});

test("reçu mêlé (une ligne sans nom figé) : la ligne sans nom ne reprend jamais le nom d'une autre", () => {
  const out = text({ lines: [line({ item_label: "Banc d'essai inventé" }), line({ public_item_key: "PI-00000069X", variant_axes: { coloris: "bleu" } })], total_amount: "694.00" });
  assert.equal(out.match(/Banc d'essai inventé/g).length, 1);
  assert.match(out, /Désignation non enregistrée Réf\. PI-\d{6} · Coloris : Bleu/i);
});
