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

test("Q18-048 : contact sans mention « facultatif » ; organisme et téléphone restent non obligatoires", () => {
  const form = source("components/contact/message-form.tsx");
  assert.doesNotMatch(form, /\(facultatif\)/);
  assert.match(form, /field\("organisation", "Organisme", "text", 200, "organization", false\)/);
  assert.match(form, /field\("phone", "Téléphone", "tel", 20, "tel", false\)/);
});

test("Q18-040 : « Cochez la confirmation » n'est plus affiché (lu par les lecteurs d'écran) ; les deux cases restent", () => {
  const flow = source("components/checkout/checkout-flow.tsx");
  assert.match(flow, /<span className="sr-only">Cochez la confirmation pour activer l'envoi\.<\/span>/);
  assert.match(flow, /data-testid="terms"/);
  assert.match(flow, /data-testid="order-confirm"/);
  assert.match(flow, /\(version \{shop\.cgv_version\}\)/, "mention de version conservée avec la case des CGV");
});
