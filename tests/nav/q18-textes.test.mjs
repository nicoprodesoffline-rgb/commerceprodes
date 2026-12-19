// Retours Q18 : textes rayés retirés des écrans devis, commande et contact. Lecture des sources : ces trois écrans n'ont pas de rendu isolé ici.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = (p) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), "utf8");

test("Q18-031 : l'intro du devis s'arrête à la demande ; le contact reste lié depuis l'encadré du conseiller", () => {
  const page = source("app/devis/page.tsx");
  assert.doesNotMatch(page, /Un conseiller PRODES vous répond|Pour une autre demande/);
  assert.match(page, /et précisez votre besoin\.<\/p>/);
  assert.match(page, /href="\/contact"/);
});

test("Q18-048 : contact sans mention « facultatif » ; organisme reste non obligatoire, téléphone obligatoire (Q18-048)", () => {
  const form = source("components/contact/message-form.tsx");
  assert.doesNotMatch(form, /\(facultatif\)/);
  assert.match(form, /field\("organisation", "Organisme", "text", 200, "organization", false\)/);
  assert.match(form, /field\("phone", "Téléphone", "tel", 20, "tel", true\)/);
});

// Mis à jour pour Q18-035/040 (décision Owner, « tout retirer ») : la seconde case et la mention de version disparaissent de l'écran ;
// la case des CGV reste, et la version en vigueur part toujours avec la commande (enregistrée côté serveur, tests/bc4/28).
test("Q18-040 : ni seconde case de confirmation, ni « Cochez la confirmation », ni « (version …) » ; la case des CGV reste et la version est envoyée", () => {
  const flow = source("components/checkout/checkout-flow.tsx");
  assert.doesNotMatch(flow, /Cochez la confirmation/);
  assert.doesNotMatch(flow, /data-testid="order-confirm"/);
  assert.doesNotMatch(flow, /\(version \{shop\.cgv_version\}\)/);
  assert.match(flow, /data-testid="terms"/);
  assert.match(flow, /terms: \{ accepted: terms, cgv_version: shop\.cgv_version \}/, "version des CGV toujours transmise");
});
