// Accessibilité (texte agrandi) : un en-tête qui prend une trop grande part de l'écran ne reste pas collé — il ne masque plus la fiche. À 100 %, rien ne change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./load-ts.mjs";

test("en-tête : collant jusqu'à 40 % de la hauteur visible, libre au-delà", () => {
  const { headerTooTall } = load("components/layout/header-fit.ts");
  // À 100 % : environ 150 px sur un téléphone de 844 (ou 568) et sur un écran de bureau : il reste collant.
  for (const [header, viewport] of [[150, 844], [150, 568], [148, 900]]) assert.equal(headerTooTall(header, viewport), false, `${header}/${viewport}`);
  // Texte agrandi, ou écran très bas : il est libéré.
  for (const [header, viewport] of [[420, 844], [600, 844], [150, 320]]) assert.equal(headerTooTall(header, viewport), true, `${header}/${viewport}`);
  assert.equal(headerTooTall(0, 844), false, "en-tête non mesuré : inchangé");
});

test("en-tête : la feuille de style le décroche, et le composant le mesure à chaque changement de taille", () => {
  const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
  assert.match(read("app/globals.css"), /body\.site-entete-libre \.site-header \{ position: static; \}/);
  const actions = read("components/layout/header-actions.tsx");
  assert.match(actions, /new ResizeObserver/);
  assert.match(actions, /headerTooTall\(header\.offsetHeight, window\.innerHeight\)/);
});
