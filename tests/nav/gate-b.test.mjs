import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";

const root = new URL("../../", import.meta.url);
const require = createRequire(import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8");
function files(directory) {
  return readdirSync(new URL(directory, root), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(`${directory}/${entry.name}`) : [`${directory}/${entry.name}`]);
}
function load(file, stubs) {
  const module = { exports: {} };
  const code = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", code)((name) => {
    if (name in stubs) return stubs[name];
    if (name.startsWith("@/")) {
      const dependency = [".ts", ".tsx"].map((extension) => name.slice(2) + extension)
        .find((candidate) => existsSync(new URL(candidate, root)));
      assert.ok(dependency, name);
      return load(dependency, stubs);
    }
    return require(name);
  }, module, module.exports);
  return module.exports;
}
function nodes(tree, predicate) {
  const found = [];
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  }
  visit(tree);
  return found;
}
function text(node) {
  if (typeof node === "string" || typeof node === "number") return String(node);
  return React.Children.toArray(node?.props?.children).map(text).join("");
}
function buyBox() {
  const values = [], setters = [];
  let cursor = 0;
  const PriceGrid = () => null;
  const VariantSelector = () => null;
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", {
    react: { ...React, useEffect() {}, useRef: (current) => ({ current }), useState(initial) {
      const index = cursor++;
      if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
      setters[index] = (next) => { values[index] = next; };
      return [values[index], setters[index]];
    } },
    "next/link": "a",
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, useCart: () => ({ add() {}, lines: [] }) },
    "@/components/product/price-grid": { PriceGrid },
    "@/components/product/variant-selector": { VariantSelector },
    "@/components/site/api": { previewCart() { assert.fail("Pas de requête réseau dans ce test"); } },
    "@/components/site/format": { price: (amount) => amount, money: (amount) => amount, basisLabel: () => "", axesText: () => "" },
  });
  const props = {
    familyName: "Produit exemple", familySlug: "produit-exemple", schema: [],
    gallery: React.createElement("div", { "data-testid": "example-gallery" }),
    items: ["item-example-a", "item-example-b"].map((key) => ({
      public_item_key: key, variant_axes: {}, axes: [], image_sha256: null,
      rows: [{ tier_quantity: 1, selected: true, unit_amount: "amount-tier", rate_id: "rate-tier" }],
    })),
  };
  let tree;
  const render = () => { cursor = 0; tree = FamilyBuyBox(props); return tree; };
  const byId = (id) => nodes(tree, (node) => node.props?.["data-testid"] === id)[0];
  const quote = (quantity, overrides = {}) => {
    setters[2]({ state: "line", key: props.items[0].public_item_key, quantity, sequence: 1,
      line: { public_item_key: props.items[0].public_item_key, quantity, accepted: true, error_codes: [],
        selection: { rate_id: "rate-current", unit_amount: "amount-current", tax_basis_or_status: null }, line_total: null },
      ...overrides });
  };
  render();
  return { render, byId, quote, PriceGrid, props,
    quantity(value) { nodes(tree, (node) => node.type === "input")[0].props.onChange({ target: { value } }); },
    variant(key) { nodes(tree, (node) => node.type === VariantSelector)[0].props.onSelect(key); },
  };
}

test("D3 : aucune formule de prix minimum dans la fiche", () => {
  for (const file of [...files("app/famille"), ...files("components/product")]) {
    assert.doesNotMatch(read(file), /à partir de/i, file);
  }
});

// V5 (02 §9.1, accord EC du 13/12) : le grand prix est le montant du serveur en 40 px, la base fiscale à part en petit, sans doublon « l'unité » ;
// à 1 il n'y a pas de total redondant, au-delà le sous-total du serveur.
test("D3 : grand prix, indication de quantité et tableau partagent la sélection serveur", () => {
  const source = read("components/product/family-buy-box.tsx");
  const priceBlock = source.slice(source.indexOf('data-testid="product-price"'), source.indexOf('data-testid="product-price"') + 700);
  assert.match(priceBlock, /money\(priced\.selection\.unit_amount\)/);
  assert.match(priceBlock, /basisLabel\(priced\.selection\.tax_basis_or_status\)/);
  assert.match(source, /selectedRateId=\{priced\?\.selection\?\.rate_id \?\? null\}/);
  assert.match(source, /price\(priced\.line_total, priced\.selection\.tax_basis_or_status\)/);
  assert.doesNotMatch(source, /const lowest|availableRows\.reduce|localeCompare/);
  const h = buyBox();
  // Décision EC du 13/12 (storefront:297-298) : avant la première réponse, le palier retenu par selectPrice au serveur pour la quantité affichée exactement.
  assert.match(text(h.byId("product-price")), /amount-tier/, "avant la réponse : le palier du serveur pour la quantité affichée, jamais un calcul local");
  assert.equal(h.byId("product-price").props["data-rate-id"], "rate-tier");
  assert.equal(h.byId("product-price").props["data-tier"], 1);
  h.quote(1);
  let tree = h.render();
  assert.equal(nodes(tree, (node) => node.type === h.PriceGrid).length, 0, "V5 (02 §9.1) : un seul prix sans prix barré, pas de grille");
  // Deux paliers : la grille revient et suit la sélection du serveur.
  for (const item of h.props.items) item.rows.push({ tier_quantity: 5, quantity_min: 5, selected: true, unit_amount: "amount-five", rate_id: "rate-five" });
  tree = h.render();
  assert.match(text(h.byId("product-price")), /amount-current/);
  assert.doesNotMatch(text(h.byId("product-price")), /l.unité/, "V5 : plus de doublon « l'unité » sous le grand prix");
  assert.equal(text(h.byId("qty-price")), "", "à 1, pas de total redondant");
  assert.equal(nodes(tree, (node) => node.type === h.PriceGrid)[0].props.selectedRateId, "rate-current");
  h.quantity("7");
  tree = h.render();
  assert.equal(h.byId("product-price"), undefined, "Le prix précédent disparaît dès la saisie");
  assert.equal(nodes(tree, (node) => node.type === h.PriceGrid)[0].props.selectedRateId, null);
  assert.doesNotMatch(text(h.byId("qty-price")), /amount-current/);
  h.quote(7, { line: { public_item_key: h.props.items[0].public_item_key, quantity: 7, accepted: true,
    selection: { rate_id: "rate-next", unit_amount: "amount-next", tax_basis_or_status: null }, line_total: null } });
  tree = h.render();
  assert.match(text(h.byId("product-price")), /amount-next/);
  assert.doesNotMatch(text(h.byId("qty-price")), /amount-current/);
  assert.equal(nodes(tree, (node) => node.type === h.PriceGrid)[0].props.selectedRateId, "rate-next");
});

test("D3 : aucun grand prix pour une réponse obsolète, refusée, en erreur ou une quantité invalide", () => {
  const h = buyBox();
  h.quote(1, { state: "loading" });
  h.render();
  // Décision EC du 13/12 (storefront:297-298) : la première demande en cours garde le palier du serveur pour cette quantité exacte.
  assert.match(text(h.byId("product-price")), /amount-tier/);
  assert.equal(h.byId("product-price").props["data-rate-id"], "rate-tier");
  h.quote(1, { line: { public_item_key: "item-example-a", quantity: 7, accepted: true, selection: { unit_amount: "amount-other" } } });
  h.render();
  assert.equal(h.byId("product-price"), undefined);
  h.quote(1, { line: { public_item_key: "item-example-b", quantity: 1, accepted: true, selection: { unit_amount: "amount-other" } } });
  h.render();
  assert.equal(h.byId("product-price"), undefined);
  h.quote(1, { line: { public_item_key: "item-example-a", quantity: 1, accepted: false, selection: { unit_amount: "amount-refused" }, error_codes: [] } });
  h.render();
  assert.equal(h.byId("product-price"), undefined);
  h.quote(1, { state: "error", text: "Réessayez", codes: [] });
  h.render();
  assert.equal(h.byId("product-price"), undefined);
  h.quote(1);
  h.quantity("");
  h.render();
  assert.equal(h.byId("product-price"), undefined);
  h.quantity("1");
  h.variant("item-example-b");
  h.render();
  assert.equal(h.byId("product-price"), undefined);
});

test("D3 (décision EC du 13/12, storefront:297-298) : avant la réponse, une quantité affichée sans palier exact n'a aucun prix", () => {
  const h = buyBox();
  h.quantity("3");
  h.render();
  assert.equal(h.byId("product-price"), undefined, "3 n'est pas un palier publié : rien avant la réponse, jamais le prix du palier 1");
  h.quote(3, { state: "loading" });
  h.render();
  assert.equal(h.byId("product-price"), undefined, "ni pendant la demande");
});

// V5 (02 UX-C07 §7.1-7.2, 01 UX-C01 ; accord EC du 13/12) : intro pleine largeur AVANT les images (nom, puis « Réf. »), puis zone produit 6/6, galerie à gauche,
// configuration et achat à droite ; ordre DOM = ordre mobile (intro, galerie, configuration) ; scène 1.5 (1.35 mobile) ; aucun bouton fixe.
test("D6 : intro puis galerie puis contrôles (ordre mobile), zone produit 6/6 sur ordinateur, aucun bouton fixe", () => {
  const h = buyBox();
  h.quote(1);
  const tree = h.render();
  const heading = h.byId("product-heading");
  const gallery = h.byId("product-gallery");
  const controls = h.byId("product-controls");
  assert.ok(heading && gallery && controls);
  const all = nodes(tree, () => true);
  assert.ok(all.indexOf(heading) < all.indexOf(gallery) && all.indexOf(gallery) < all.indexOf(controls), "intro, galerie, configuration");
  const headingNodes = nodes(heading, () => true);
  assert.ok(headingNodes.findIndex((node) => node.type === "h1") < headingNodes.indexOf(h.byId("selected-variant")), "le nom, puis la référence");
  assert.equal(headingNodes.indexOf(h.byId("product-price")), -1, "le prix est dans l'encadré d'achat, pas dans l'intro");
  assert.ok(nodes(controls, () => true).includes(h.byId("product-price")));
  const layout = nodes(tree, (node) => /\bproduct-layout\b/.test(node.props?.className ?? ""))[0];
  assert.match(layout.props.className, /min-\[1051px\]:grid-cols-2/, "deux colonnes égales sur ordinateur");
  assert.doesNotMatch(read("app/famille/[slug]/page.tsx"), /58fr|42fr/);
  assert.match(read("components/product/gallery.tsx"), /aspect-\[1\.35\].*md:aspect-\[1\.5\]/);
  const button = nodes(controls, (node) => node.props?.className?.includes("product-add-to-cart"))[0];
  assert.doesNotMatch(button.props.className, /\bfixed\b/, "aucun bouton fixe recouvrant (01 UX-C01)");
});

test("D9 / D11 / D4 : actions rouges, liens de liste discrets et référence publique courte (D6)", () => {
  const source = read("components/site/selection-views.tsx");
  assert.doesNotMatch(source, /bg-ink/);
  assert.match(source, /bg-brand.*hover:bg-brand-dark/);
  // V5 (02 §7.1, accord EC du 13/12) : Ma sélection et Comparer sont des actions de l'intro, à droite ; « Réf. PI-… » courte sous le nom.
  const page = read("app/famille/[slug]/page.tsx");
  const actions = page.slice(page.indexOf("actions={"), page.indexOf("delivery={"));
  for (const name of ["WishlistButton", "CompareButton"]) assert.match(actions, new RegExp(`<${name} slug=\\{family\\.slug\\}`));
  assert.match(read("components/product/family-buy-box.tsx"), /Réf\. <span[^>]*data-testid="item-ref"[^>]*>\{shortRef\(item\.public_item_key\)\}/);
});
