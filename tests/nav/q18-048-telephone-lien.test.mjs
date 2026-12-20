// Q18-048 : sur « Nous contacter », le téléphone publié dans les réglages est cliquable ; aucun numéro écrit dans le code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("carte Contact PRODES : lien d'appel construit depuis le réglage, texte affiché tel que publié", () => {
  const page = readFileSync(new URL("../../app/contact/page.tsx", import.meta.url), "utf8");
  assert.match(page, /data-testid="shop-phone"><a href=\{`tel:\$\{shop\.phone\.replace\(\/\[\^\+\\d\]\/g, ""\)\}`\}[^>]*>\{shop\.phone\}<\/a>/);
  assert.doesNotMatch(page, /\b0\d(?:[ .]?\d{2}){4}\b/);
});
