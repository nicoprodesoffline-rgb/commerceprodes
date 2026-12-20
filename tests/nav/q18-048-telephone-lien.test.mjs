// Q18-048 : sur « Nous contacter », le téléphone publié dans les réglages est cliquable ; aucun numéro écrit dans le code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./load-ts.mjs";

const { telHref } = load("components/site/format.ts");

test("le numéro composé : espaces et ponctuation retirés ; avec un indicatif, le « (0) » facultatif part aussi (numéros inventés)", () => {
  assert.equal(telHref("04 00.00-00 00"), "tel:0400000000");
  assert.equal(telHref("+33 (0)4 00 00 00 00"), "tel:+33400000000");
  assert.equal(telHref("+33 ( 0 ) 4 00 00 00 00"), "tel:+33400000000");
  assert.equal(telHref("(04) 00 00 00 00"), "tel:0400000000");
});

test("carte Contact PRODES : lien construit depuis le réglage, texte affiché tel que publié", () => {
  const page = readFileSync(new URL("../../app/contact/page.tsx", import.meta.url), "utf8");
  assert.match(page, /data-testid="shop-phone"><a href=\{telHref\(shop\.phone\)\}[^>]*>\{shop\.phone\}<\/a>/);
  assert.doesNotMatch(page, /\b0\d(?:[ .]?\d{2}){4}\b/);
});
