// Q18-045 (demande client « Collectivité : uniquement mandat administratif », retenue par le propriétaire le 18/12 ; page de pilotage q18-types-clients) :
// une collectivité ne se voit proposer que le mandat administratif, et le serveur refuse tout autre moyen envoyé pour elle.
// Partie READY seulement : l'envoi du devis à signer et la validation manuelle par Prodes restent sous condition (rien ici).
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load-ts.mjs";

const { paymentMethodsFor, checkPaymentMethod } = load("lib/site-requests/fields.ts");

test("collectivité : le mandat administratif seul ; chèque et virement refusés (règle payment_method), le mandat accepté", () => {
  assert.deepEqual([...paymentMethodsFor("collectivite")], ["mandat_administratif"]);
  for (const m of ["cheque", "virement"]) assert.deepEqual(checkPaymentMethod(m, "collectivite"), { ok: false, rules: ["payment_method"] }, m);
  assert.deepEqual(checkPaymentMethod("mandat_administratif", "collectivite"), { ok: true, value: "mandat_administratif" });
});

test("les autres types ne changent pas : particulier sans mandat (Q18-039), entreprise, association et type absent avec les trois", () => {
  assert.deepEqual([...paymentMethodsFor("particulier")], ["cheque", "virement"]);
  for (const type of ["entreprise", "association", null]) assert.deepEqual([...paymentMethodsFor(type)], ["cheque", "virement", "mandat_administratif"], String(type));
});
