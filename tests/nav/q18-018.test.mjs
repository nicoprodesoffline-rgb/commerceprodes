// Q18-018 — la fiche dit les moyens de paiement réellement proposés à la commande, en texte (aucun logo), et rien quand la commande n'est pas possible.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./load-ts.mjs";

const commerce = {
  ready: true, sequence: 1, tax_rate: "20.00", delivery: { label: "x", amount_ht: "0.00" }, privacy: { version: "1", text: "x" }, cgv_version: "1",
  payment: { cheque: { label: "Chèque inventé", instructions: "" }, virement: { label: "Virement inventé", instructions: "" }, mandat_administratif: { label: "Mandat inventé", instructions: "" } },
};
const item = (extra = {}) => ({ rows: [{ selected: true }], ...extra });

test("Q18-018 : commande possible — les libellés publiés, dans l'ordre du site, et « selon votre type de client »", () => {
  const { paymentNote } = load("lib/site-commerce/payment-note.ts");
  assert.equal(paymentNote(commerce, true, [item()]), "Moyens de paiement : Chèque inventé · Virement inventé · Mandat inventé. Selon votre type de client, choisi à la commande.");
});

test("Q18-018 : rien si les réglages de vente manquent, si la demande en ligne est fermée, ou si aucun article ne s'achète", () => {
  const { paymentNote } = load("lib/site-commerce/payment-note.ts");
  assert.equal(paymentNote({ ready: false }, true, [item()]), null);
  assert.equal(paymentNote(commerce, false, [item()]), null);
  assert.equal(paymentNote(commerce, true, [item({ commercial_state: "on_request" }), { rows: [{ selected: false }] }]), null);
  assert.equal(paymentNote(commerce, true, []), null);
});

test("Q18-018 : la fiche publiée pose la ligne sous l'encadré d'achat ; l'aperçu d'un produit non créé ne la porte pas", () => {
  assert.match(readFileSync(new URL("../../app/famille/[slug]/page.tsx", import.meta.url), "utf8"), /data-testid="payment-note"/);
  assert.doesNotMatch(readFileSync(new URL("../../app/apercu/[id]/family-preview.tsx", import.meta.url), "utf8"), /payment/i);
});
