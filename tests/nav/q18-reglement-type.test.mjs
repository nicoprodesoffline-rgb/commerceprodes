// Q18-039 : « un particulier ne peut pas payer en mandat administratif » (décision Owner, #130, 18/12). Seul cas réglé par la décision :
// les autres types de client gardent les trois règlements.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load-ts.mjs";

const { paymentMethodsFor, checkPaymentMethod } = load("lib/site-requests/fields.ts");
const ALL = ["cheque", "virement", "mandat_administratif"];

test("particulier : chèque et virement seulement ; entreprise, association et type absent : inchangé (collectivité : Q18-045, mandat seul)", () => {
  assert.deepEqual([...paymentMethodsFor("particulier")], ["cheque", "virement"]);
  for (const type of ["entreprise", "association", null]) assert.deepEqual([...paymentMethodsFor(type)], ALL, String(type));
  assert.deepEqual(checkPaymentMethod("mandat_administratif", "particulier"), { ok: false, rules: ["payment_method"] });
  assert.equal(checkPaymentMethod("virement", "particulier").ok, true);
  assert.equal(checkPaymentMethod("mandat_administratif", "collectivite").ok, true);
});
