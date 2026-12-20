// Fiche avec accessoires (décision de l'Owner, DA5 à DA7 du 03/12 ; mots d'UX Forge du 08/12) : minimum de commande d'un accessoire, produit à 0,
// total sans « — », ligne d'accessoire « Accessoire de <famille> ». Aucun serveur, aucun catalogue ; données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";

const root = new URL("../../", import.meta.url);
const require = createRequire(import.meta.url);
function load(file, stubs) {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL(file, root), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", code)((name) => {
    if (name in stubs) return stubs[name];
    if (name.startsWith("@/")) {
      const dependency = [".ts", ".tsx"].map((extension) => name.slice(2) + extension).find((candidate) => existsSync(new URL(candidate, root)));
      assert.ok(dependency, name);
      return load(dependency, stubs);
    }
    return require(name);
  }, module, module.exports);
  return module.exports;
}
function nodes(tree, predicate) {
  const found = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
}
const text = (node) => (typeof node === "string" || typeof node === "number" ? String(node) : React.Children.toArray(node?.props?.children).map(text).join(""));
const byTestId = (tree, id) => nodes(tree, (n) => n.props?.["data-testid"] === id);

/** Le moteur de `useState` des tests : chaque appel garde sa place, les setters écrivent pour le rendu suivant. */
function hooks() {
  const values = [], setters = [];
  let cursor = 0;
  return {
    values, setters, reset() { cursor = 0; },
    react: { ...React, useEffect() {}, useId: () => "t", useRef: (current) => ({ current }), useState(initial) {
      const index = cursor++;
      if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
      setters[index] = (next) => { values[index] = typeof next === "function" ? next(values[index]) : next; };
      return [values[index], setters[index]];
    } },
  };
}
const common = (react) => ({
  react,
  "next/link": "a",
  "next/navigation": { useRouter: () => ({ push() {} }) },
  "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, useCart: () => ({ add() {}, lines: [] }) },
  "@/components/site/media-image": { MediaImage: () => null },
  "@/components/site/api": { previewCart() { assert.fail("Pas de requête réseau dans ce test"); } },
});

const row = (tier) => ({ tier_quantity: tier, selected: true, error_codes: [], rate_id: "r", unit_amount: "1.00", currency: "EUR", tax_basis_or_status: "HT", quantity_min: tier });

test("bloc des accessoires : « − » s'arrête au minimum de commande ; sous le minimum, la ligne le dit et la quantité est invalide", () => {
  const h = hooks();
  const { AccessoryPicker } = load("components/product/accessory-picker.tsx", common(h.react));
  const asked = [];
  const props = (picked) => ({
    accessories: [{ key: "PI-A", name: "Housse inventée", image_sha256: null, rows: [row(5)] }],
    picked, onPick() {}, onQuantity: (_key, v) => asked.push(v), lineOf: () => null, minimumOf: () => 5,
  });
  h.reset();
  let tree = AccessoryPicker(props({}));
  const input = (t) => nodes(t, (n) => n.type === "input" && n.props.type === "text")[0];
  assert.equal(input(tree).props.disabled, true, "quantité grisée tant que la case est vide");
  assert.equal(input(tree).props.value, "5", "elle montre le minimum");
  h.reset();
  tree = AccessoryPicker(props({ "PI-A": "5" }));
  const minus = () => nodes(tree, (n) => n.type === "button" && /Diminuer/.test(n.props["aria-label"] ?? ""))[0];
  minus().props.onClick();
  assert.deepEqual(asked, ["5"], "« − » ne descend pas sous le minimum");
  assert.equal(byTestId(tree, "accessory-minimum").length, 0);
  h.reset();
  tree = AccessoryPicker(props({ "PI-A": "3" }));
  assert.equal(text(byTestId(tree, "accessory-minimum")[0]), "Quantité minimale : 5");
  assert.equal(input(tree).props["aria-invalid"], true);
});

function buyBox() {
  const h = hooks();
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", {
    ...common(h.react),
    "@/components/product/price-grid": { PriceGrid: () => null },
    "@/components/product/variant-selector": { VariantSelector: () => null },
    "@/components/product/accessory-picker": { AccessoryPicker: () => null, firstTierPrice: () => null },
  });
  const item = (key, type, accessoire, tier) => ({
    public_item_key: key, variant_axes: { coloris: type === "Produit" ? "rouge" : "rv-none", type, accessoire },
    axes: type === "Produit" ? [{ label: "Coloris", value: "rouge" }, { label: "Type", value: "Produit" }] : [{ label: "Type", value: "Accessoire" }, { label: "Accessoire", value: accessoire }],
    image_sha256: null, rows: [row(tier)],
  });
  const props = {
    familyName: "Chaise inventée", familySlug: "chaise-inventee",
    schema: [{ axis: "coloris", label: "Coloris", values: ["rouge"] }, { axis: "type", label: "Type", values: ["Produit", "Accessoire"] }, { axis: "accessoire", label: "Accessoire", values: ["Housse inventée"] }],
    items: [item("PI-A0", "Accessoire", "Housse inventée", 5), item("PI-P1", "Produit", "rv-none", 1)],
  };
  let tree;
  // Ordre des états de la fiche : variante, quantité, aperçu, attente, retour, accessoires cochés, aperçu combiné.
  const STATE = { qty: 1, picked: 5 };
  const render = () => { h.reset(); tree = FamilyBuyBox(props); return tree; };
  render();
  return {
    render, set(name, value) { h.setters[STATE[name]](value); return render(); },
    addButton: () => nodes(tree, (n) => n.type === "button" && /product-add-to-cart/.test(n.props.className ?? ""))[0],
  };
}

test("fiche : un accessoire coché sous son minimum grise le bouton ; au minimum, le bouton compte deux lignes « (2) » (V5, 02 §9.1)", () => {
  const b = buyBox();
  let tree = b.set("picked", { "PI-A0": "3" });
  assert.equal(b.addButton().props.disabled, true, "sous le minimum : rien ne part, pas même « sans prix »");
  assert.equal(text(byTestId(tree, "summary-total")[0]).includes("Sur devis"), false);
  tree = b.set("picked", { "PI-A0": "5" });
  assert.equal(b.addButton().props.disabled, false);
  assert.equal(text(b.addButton()), "Ajouter au panier (2)", "V5 : le nombre de lignes entre parenthèses");
  assert.equal(byTestId(tree, "summary-line").length, 2);
  assert.equal(/Type|Produit/.test(text(byTestId(tree, "summary-line")[0])), false, "« Type : Produit » n'est plus écrit");
});

test("DA7 : produit à 0, sa ligne est masquée dans le total ; rien de choisi : « Total » sans montant, jamais « — », bouton grisé (UX Forge, 08/12)", () => {
  const b = buyBox();
  let tree = b.set("picked", { "PI-A0": "5" });
  tree = b.set("qty", "0");
  const lines = byTestId(tree, "summary-line").map(text);
  assert.equal(lines.length, 1, lines.join(" | "));
  assert.match(lines[0], /^5 × Housse inventée/);
  assert.equal(text(byTestId(tree, "accessories-only")[0]), "Commander aussi ce produit");
  assert.equal(text(b.addButton()), "Ajouter au panier (1)");
  tree = b.set("picked", {});
  assert.equal(byTestId(tree, "summary-line").length, 0);
  assert.equal(text(byTestId(tree, "summary-total")[0]), "Total");
  assert.equal(text(byTestId(tree, "order-summary")[0]).includes("—"), false);
  assert.equal(text(byTestId(tree, "add-bar")[0]).includes("—"), false);
  assert.equal(b.addButton().props.disabled, true);
});

test("ligne d'accessoire au panier : le nom de l'accessoire, puis « Accessoire de <famille> » (UX Forge, 08/12)", () => {
  const { ACCESSORY_OF, axesText } = load("components/site/format.ts", {});
  assert.equal(axesText([{ label: ACCESSORY_OF, value: "Chaise inventée" }]), "Accessoire de Chaise inventée");
  assert.equal(axesText([{ label: "Coloris", value: "rouge" }]), "Coloris : Rouge", "les autres lignes ne changent pas");
});
