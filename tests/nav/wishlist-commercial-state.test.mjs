// Lot E1 (V5.2), ajout de PRODUIT : « Tout ajouter au panier » des favoris ne met jamais au panier un article « Prix sur demande » ou « Temporairement indisponible »
// (décision de l'Owner du 18/12 : ces articles se demandent par devis, sans panier). L'acheteur apprend combien ont été laissés de côté, lesquels et pourquoi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addWishlistToCart } from "../../components/site/wishlist-cart.ts";

const family = (slug) => ({ slug, name: `Famille ${slug}`, single: { public_item_key: `PI-${slug}`, variant_axes: { size: "L" }, axes: [{ label: "Taille", value: "L" }] } });
// Comme l'aperçu serveur (app/api/site/cart/preview/route.ts) : un article qui a un état n'a aucune fenêtre (PRICE_WINDOW_UNAVAILABLE) et porte commercial_state.
const response = (key, state) => ({
  status: 200, network: false,
  json: { catalogue_sequence: 7, lines: [state
    ? { public_item_key: key, quantity: 1, accepted: false, selection: null, error_codes: ["PRICE_WINDOW_UNAVAILABLE"], commercial_state: state }
    : { public_item_key: key, quantity: 1, accepted: true, selection: { unit_amount: "12.00" }, error_codes: [] }] },
});
const STATES = { "PI-dem": "on_request", "PI-ind": "unavailable" };

test("favoris → panier : « sur demande » et « indisponible » sont laissés de côté avec leur état ; les autres sont ajoutés", async () => {
  const added = [];
  const result = await addWishlistToCart([family("dem"), family("ok"), family("ind")], async ([l]) => response(l.public_item_key, STATES[l.public_item_key]), (...args) => added.push(args));
  assert.deepEqual(added.map(([d]) => d.public_item_key), ["PI-ok"], "seul l'article vendable entre au panier");
  assert.equal(result.added, 1);
  assert.equal(result.unpriced, 0, "jamais compté comme un ajout sans prix");
  assert.deepEqual(result.setAside.map(({ family, state }) => [family.slug, state]), [["dem", "on_request"], ["ind", "unavailable"]]);
  assert.deepEqual(result.refused, [], "ce n'est pas un refus du serveur");
});

test("sans état (génération d'avant la clé), une ligne sans fenêtre garde le comportement d'avant : ajout sans prix signalé", async () => {
  const added = [];
  const noState = { status: 200, network: false, json: { catalogue_sequence: 7, lines: [{ public_item_key: "PI-a", quantity: 1, accepted: false, selection: null, error_codes: ["PRICE_WINDOW_UNAVAILABLE"] }] } };
  const result = await addWishlistToCart([family("a")], async () => noState, (...args) => added.push(args));
  assert.equal(result.added, 1);
  assert.equal(result.unpriced, 1);
  assert.deepEqual(result.setAside, []);
});

test("la page des favoris dit combien ont été laissés de côté, lesquels, avec le libellé de leur état, et que le devis reste possible", () => {
  const view = readFileSync(new URL("../../components/site/selection-views.tsx", import.meta.url), "utf8");
  assert.match(view, /data-testid="wishlist-set-aside"/);
  assert.match(view, /result\.setAside\.length/);
  assert.match(view, /COMMERCIAL_STATE_LABEL\[state\]/, "le libellé de l'Owner pour chaque produit");
  assert.match(view, /laissé\$\{result\.setAside\.length > 1 \? "s" : ""\} de côté/);
  assert.match(view, /ne se commande\$\{result\.setAside\.length > 1 \? "nt" : ""\} pas en ligne pour le moment ; demandez un devis depuis \$\{result\.setAside\.length > 1 \? "leur" : "sa"\} fiche\./);
});
