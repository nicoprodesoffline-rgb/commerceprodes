// Lot E1 (V5.2) : aide partagée `commercialStateOf` (lib/site-catalog/commercial-state.ts), utilisée par la fiche (PRODUIT, E2), le panier et le tiroir.
// Contrat c0v2 (Factory ee4a7f8e1) : item.commercial_state ∈ {null, "on_request", "unavailable"} ; décision de l'Owner du 18/12 :
// « Prix sur demande » (mention + devis, sans panier) et « Temporairement indisponible » (fiche visible, prix masqué, panier fermé, devis possible).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMMERCIAL_STATE_LABEL, commercialStateOf } from "../../lib/site-catalog/commercial-state.ts";

const doc = (rel) => JSON.parse(readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8"));
const items = (d) => d.families.flatMap((f) => f.items);

test("commercialStateOf : les deux états du contrat, et null pour tout le reste (clé nulle, absente d'une génération d'avant la clé, valeur inconnue)", () => {
  assert.equal(commercialStateOf({ commercial_state: "on_request" }), "on_request");
  assert.equal(commercialStateOf({ commercial_state: "unavailable" }), "unavailable");
  assert.equal(commercialStateOf({ commercial_state: null }), null);
  assert.equal(commercialStateOf({}), null, "génération active publiée avant la clé : vendable comme avant");
  assert.equal(commercialStateOf({ commercial_state: "sold_out" }), null, "liste fermée : jamais un état inventé");
  assert.equal(commercialStateOf(null), null);
  assert.equal(commercialStateOf(undefined), null);
});

test("libellés décidés par l'Owner (18/12), un par état", () => {
  assert.deepEqual(COMMERCIAL_STATE_LABEL, { on_request: "Prix sur demande", unavailable: "Temporairement indisponible" });
});

test("sur les documents du contrat : l'état publié est lu article par article ; le témoin d'avant la clé ne porte aucun état", () => {
  for (const [file, state] of [["snapshot_v2_commercial_state_on_request.json", "on_request"], ["snapshot_v2_commercial_state_unavailable.json", "unavailable"]]) {
    const all = items(doc(`c0v2/fixtures/documents/V2_CATALOGUE/${file}`));
    const states = all.map(commercialStateOf);
    assert.ok(states.includes(state), file);
    for (const [i, it] of all.entries()) if (states[i] !== null) assert.equal(it.public_sell_price_windows.length, 0, `${file} : un état, aucune fenêtre de prix`);
  }
  assert.ok(items(doc("tests/bc2/etat-commercial/snapshot_v2_avant_etat_commercial.json")).every((it) => commercialStateOf(it) === null));
});

test("le catalogue servi garde l'état de l'article (lib/site-catalog/catalog.ts), par l'aide partagée", () => {
  const reader = readFileSync(new URL("../../lib/site-catalog/catalog.ts", import.meta.url), "utf8");
  assert.match(reader, /commercial_state\?: CommercialState;/, "type Item");
  assert.match(reader, /\.\.\.commercialStateField\(i\)/, "chaque article construit passe par l'aide");
});
