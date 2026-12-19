// P3 de relecture : au clavier, à 390 px, « Panier » (barre du bas) n'était atteint qu'après tout le pied de page. La barre est fixée à l'écran :
// sa place dans la page ne change que l'ordre de lecture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("la barre du bas vient après l'en-tête et avant le contenu et le pied de page", () => {
  const layout = readFileSync(new URL("../../app/layout.tsx", import.meta.url), "utf8");
  const at = (mark) => { assert.equal(layout.split(mark).length, 2, mark); return layout.indexOf(mark); };
  assert.ok(at("<SiteHeader ") < at("<MobileBottomNav "), "après l'en-tête");
  assert.ok(at("<MobileBottomNav ") < at('<main id="contenu"'), "avant le contenu");
});
