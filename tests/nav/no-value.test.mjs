// Valeur réservée « rv-none » (« pas de valeur » : option ou accessoire sur un axe qui ne le concerne pas) : jamais affichée, nulle part où l'acheteur lit un axe.
// Famille mixte : un axe « Type » (Produit / Accessoire / Option), un accessoire sans dimension. Aucun serveur, aucun catalogue.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function load(file) {
  const cache = new Map();
  function read(filename) {
    if (filename.endsWith(".json")) return JSON.parse(fs.readFileSync(filename, "utf8")); // tables de pastilles (palette.json, ral.json)
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
    const localRequire = (name) => {
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        return read([base, `${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f)));
      }
      if (name === "react") return { ...React, useId: () => "t", useState: (initial) => [initial, () => {}] };
      return require(name);
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  }
  return read(path.join(root, file));
}
const { selectorAxes } = load("lib/site-catalog/view.ts");
const { axesText, shownAxes } = load("components/site/format.ts");
const { axesLabel } = load("lib/format.ts");
const { lookUp } = load("lib/site-catalog/family-lookup.ts");
const { VariantSelector } = load("components/product/variant-selector.tsx");
const { openingKey } = load("lib/site-catalog/conditionnement.ts");
const { splitAccessories } = load("lib/site-catalog/variant-choice.ts");
const { ReceiptDetails } = load("components/checkout/receipt-details.tsx");

const AXES = [{ axis_key: "type", label: "Type" }, { axis_key: "dimension", label: "Dimensions" }];
const item = (key, type, dimension) => ({ public_item_key: key, variant_axes: { type, dimension } });
const FAMILY = { slug: "mixte", name: "Table", description_short: "d", image_main_sha256: "", axes: AXES, items: [item("P1", "Produit", "120 cm"), item("P2", "Produit", "140 cm"), item("A1", "Accessoire", "rv-none")] };

const nodes = (tree, predicate) => {
  const found = [];
  (function walk(node) {
    if (!node || typeof node !== "object") return;
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, walk);
  })(tree);
  return found;
};

test("fiche : aucune pastille « rv-none » parmi les valeurs de l'axe ; les axes gardent l'ordre et les libellés", () => {
  assert.deepEqual(selectorAxes(FAMILY), [
    { axis: "type", label: "Type", values: ["Produit", "Accessoire"] },
    { axis: "dimension", label: "Dimensions", values: ["120 cm", "140 cm"] },
  ]);
});

test("sélecteur : sur un accessoire, l'axe Dimensions n'affiche aucune valeur « rv-none », ni dans l'intitulé ni en pastille ; ses valeurs restent cliquables et recalent", () => {
  const calls = [];
  const tree = VariantSelector({
    options: [...selectorAxes(FAMILY)].reverse(), items: FAMILY.items, selectedKey: "A1", onSelect: (key) => calls.push(key),
  });
  const html = renderToStaticMarkup(tree);
  assert.equal(html.includes("rv-none"), false);
  assert.equal(html.toLowerCase().includes("rv-none"), false);
  const groups = nodes(tree, (n) => n.type === "fieldset").map((n) => n.props["data-axis"]);
  assert.deepEqual(groups, ["type", "dimension"], "Type en premier");
  const radios = nodes(tree, (n) => n.type === "input");
  assert.deepEqual(radios.map((n) => n.props.value), ["Produit", "Accessoire", "120 cm", "140 cm"]);
  assert.deepEqual(radios.filter((n) => n.props.checked).map((n) => n.props.value), ["Accessoire"], "aucune dimension n'est cochée sur l'accessoire");
  assert.deepEqual(radios.map((n) => n.props.disabled), [undefined, undefined, undefined, undefined]);
  radios.find((n) => n.props.value === "140 cm").props.onChange(); // clic sur une dimension : on quitte l'accessoire
  assert.deepEqual(calls, ["P2"]);
});

test("sélecteur : un axe qui n'a qu'une valeur pour les produits mais pas pour l'accessoire n'est pas « seule option » (le clic recale)", () => {
  const items = [item("P1", "Produit", "120 cm"), item("A1", "Accessoire", "rv-none")];
  const tree = VariantSelector({ options: [{ axis: "dimension", label: "Dimensions", values: ["120 cm", "rv-none"] }], items, selectedKey: "A1", onSelect() {} });
  const html = renderToStaticMarkup(tree);
  assert.equal(html.includes("seule option"), false);
  assert.equal(html.includes("rv-none"), false);
  assert.equal(nodes(tree, (n) => n.type === "input").length, 1, "une seule pastille : 120 cm");
  // Tous les articles ont une dimension : le libellé « seule option » reste.
  const alone = VariantSelector({ options: [{ axis: "dimension", label: "Dimensions", values: ["120 cm"] }], items: [item("P1", "Produit", "120 cm")], selectedKey: "P1", onSelect() {} });
  assert.match(renderToStaticMarkup(alone), /120 cm.*seule option/);
});

// Famille mixte, forme de l'instantané donnée par eb : Type après les axes du produit, puis « accessoire » (« rv-none » pour un produit, le nom pour un
// accessoire) ; Items triés par identifiant, un accessoire peut venir avant le produit. Données inventées.
const MIXED_AXES = [{ axis_key: "coloris", label: "Coloris" }, { axis_key: "type", label: "Type" }, { axis_key: "accessoire", label: "Choix de l'accessoire" }];
const mixedItem = (key, coloris, type, accessoire) => ({ public_item_key: key, variant_axes: { coloris, type, accessoire } });
const mixed = (accessories) => {
  const items = [...accessories.map((name, n) => mixedItem(`PI-A${n}`, "rv-none", "Accessoire", name)), mixedItem("PI-P1", "rouge", "Produit", "rv-none"), mixedItem("PI-P2", "bleu", "Produit", "rv-none")];
  return { items, schema: selectorAxes({ ...FAMILY, axes: MIXED_AXES, items }) };
};
const fieldsets = (tree) => nodes(tree, (n) => n.type === "fieldset");
const accessoryInputs = (tree) => nodes(tree, (n) => n.type === "input" && n.props.name?.endsWith("-accessoire"));

for (const names of [["Housse inventée", "Coussin inventé"], ["Housse inventée"]]) {
  test(`famille mixte, ${names.length} accessoire(s) : les sélecteurs ne portent que le produit ; les accessoires passent sous le produit (Owner, DA5 du 03/12, remplace la 110e série)`, () => {
    const { items, schema } = mixed(names);
    const split = splitAccessories(schema, items);
    assert.deepEqual(split.schema.map((a) => a.axis), ["coloris"], "ni « Type », ni « accessoire » parmi les sélecteurs");
    assert.deepEqual(split.items.map((i) => i.public_item_key), ["PI-P1", "PI-P2"]);
    assert.deepEqual(split.accessories.map((i) => i.variant_axes.accessoire), names, "les accessoires, dans l'ordre publié");
    assert.equal(split.schema[0].values.includes("rv-none"), false);
    const calls = [];
    const tree = VariantSelector({ options: split.schema, items: split.items, selectedKey: "PI-P1", onSelect: (k) => calls.push(k) });
    assert.deepEqual(fieldsets(tree).map((n) => n.props["data-axis"]), ["coloris"]);
    assert.deepEqual(accessoryInputs(tree), [], "aucun choix d'accessoire dans les sélecteurs");
    const html = renderToStaticMarkup(tree);
    assert.equal(/Choix de l|Accessoire|rv-none/i.test(html), false, html);
    // Un clic sur un coloris ne peut mener qu'à un produit.
    nodes(tree, (n) => n.type === "input" && n.props.value === "bleu")[0].props.onChange();
    assert.deepEqual(calls, ["PI-P2"]);
  });
}

test("famille sans accessoire, ou faite seulement d'accessoires : la famille reste telle quelle", () => {
  const { items, schema } = mixed([]);
  assert.deepEqual(splitAccessories(schema, items), { schema, items, accessories: [] });
  const only = mixed(["Housse inventée"]).items.slice(0, 1);
  assert.equal(splitAccessories(schema, only).accessories.length, 0);
  assert.deepEqual(splitAccessories([{ axis: "coloris", values: ["rouge"] }], items).accessories, [], "sans axe « type », rien n'est un accessoire");
});

test("ouverture de la fiche sur le produit principal (« Type » = « Produit »), même quand les accessoires viennent avant par leur identifiant (Owner, 109e série)", () => {
  const { items, schema } = mixed(["Housse inventée", "Coussin inventé"]);
  assert.equal(openingKey(items, schema, undefined), "PI-P1", "la fiche s'ouvre sur le produit, pas sur PI-A0");
  assert.deepEqual(schema.find((a) => a.axis === "type").values, ["Produit", "Accessoire"], "dans « Type », « Produit » avant « Accessoire », même si un accessoire vient en premier");
  assert.deepEqual(nodes(VariantSelector({ options: schema, items, selectedKey: "PI-A0", onSelect() {} }), (n) => n.type === "input" && n.props.name?.endsWith("-type")).map((n) => n.props.value), ["Produit", "Accessoire"]);
  assert.equal(openingKey(items, schema, "PI-A1"), "PI-A1", "?article= d'un accessoire garde la priorité");
  // Conditionnements : le plus petit, parmi les produits seulement (un accessoire, sans conditionnement, passerait sinon devant).
  const packed = [
    { public_item_key: "PI-A0", variant_axes: { type: "Accessoire", accessoire: "Housse inventée", conditionnement: "rv-none" } },
    { public_item_key: "PI-P1", variant_axes: { type: "Produit", accessoire: "rv-none", conditionnement: "Lot de 11" } },
    { public_item_key: "PI-P2", variant_axes: { type: "Produit", accessoire: "rv-none", conditionnement: "Unitaire" } },
  ];
  assert.equal(openingKey(packed, [{ axis: "type" }, { axis: "accessoire" }, { axis: "conditionnement" }], undefined), "PI-P2");
  // Sans axe « type » (famille simple) : l'ouverture d'avant, le premier Item ; sans aucun « Produit » : le premier Item aussi.
  assert.equal(openingKey(items, [{ axis: "coloris" }], undefined), "PI-A0");
  assert.equal(openingKey(items.slice(0, 2), schema, undefined), "PI-A0");
});

test("un axe produit nommé « Type de … » (type_assise) placé avant « type » ne remplace pas l'axe Type : ouverture et partage suivent « type »", () => {
  const axes = [{ axis_key: "type_assise", label: "Type de siège" }, ...MIXED_AXES];
  const at = (key, assise, coloris, type, accessoire) => ({ public_item_key: key, variant_axes: { type_assise: assise, coloris, type, accessoire } });
  const items = [at("PI-A0", "rv-none", "rv-none", "Accessoire", "Housse inventée"), at("PI-P1", "Fixe", "rouge", "Produit", "rv-none"), at("PI-P2", "Pivotant", "rouge", "Produit", "rv-none")];
  const schema = selectorAxes({ ...FAMILY, axes, items });
  assert.equal(openingKey(items, schema, undefined), "PI-P1");
  const split = splitAccessories(schema, items);
  assert.deepEqual(split.schema.map((a) => a.axis), ["type_assise", "coloris"], "« Type de siège » reste un sélecteur du produit");
  assert.deepEqual(split.accessories.map((i) => i.public_item_key), ["PI-A0"]);
});

test("famille sans axe « type » : un axe nommé « accessoire » n'est jamais grisé", () => {
  const items = [{ public_item_key: "K1", variant_axes: { accessoire: "Housse inventée" } }, { public_item_key: "K2", variant_axes: { accessoire: "Coussin inventé" } }];
  const tree = VariantSelector({ options: [{ axis: "accessoire", label: "Accessoire", values: ["Housse inventée", "Coussin inventé"] }], items, selectedKey: "K1", onSelect() {} });
  assert.deepEqual(accessoryInputs(tree).map((n) => n.props["aria-disabled"]), [undefined, undefined]);
});

test("sélecteur : un axe qui ne porte que « rv-none » n'est pas affiché du tout", () => {
  const tree = VariantSelector({ options: [{ axis: "dimension", label: "Dimensions", values: ["rv-none"] }, { axis: "type", label: "Type", values: ["Produit", "Accessoire"] }], items: [], selectedKey: "", onSelect() {} });
  assert.deepEqual(nodes(tree, (n) => n.type === "fieldset").map((n) => n.props["data-axis"]), ["type"]);
});

test("panier, devis, reçu : la ligne n'affiche pas l'axe sans valeur ; sans aucun axe à montrer, le panier lit « Modèle unique » et un ancien reçu dit la désignation absente", () => {
  assert.equal(axesText([{ label: "Type", value: "Accessoire" }, { label: "Dimensions", value: "rv-none" }]), "Type : Accessoire");
  assert.equal(axesText([{ label: "Dimensions", value: "rv-none" }]), "Modèle unique");
  assert.deepEqual(shownAxes([{ label: "Dimensions", value: "rv-none" }, { label: "Couleur", value: "" }, { label: "Type", value: "Option" }]), [{ label: "Type", value: "Option" }]);
  assert.equal(axesLabel({ type: "Accessoire", dimension: "rv-none" }), "Type : Accessoire");
  const html = renderToStaticMarkup(ReceiptDetails({
    isOrder: true,
    receipt: { lines: [
      { public_item_key: "PI-000000CHJ", variant_axes: { type: "Accessoire", dimension: "rv-none" }, quantity: 2, unit_amount: "5.00", tax_basis_or_status: "UNQUALIFIED", line_total: "10.00" },
      { public_item_key: "PI-000000CJS", variant_axes: { dimension: "rv-none" }, quantity: 1, unit_amount: "5.00", tax_basis_or_status: "UNQUALIFIED", line_total: "5.00" },
    ] },
  }));
  assert.equal(html.includes("rv-none"), false);
  assert.match(html, /Type : Accessoire/);
  assert.equal(html.includes("Dimensions"), false);
  assert.match(html, /Désignation non enregistrée/);
});

test("favoris et comparateur : l'article unique ne porte pas l'axe sans valeur, mais garde ses axes complets pour le panier côté serveur", () => {
  const one = { ...FAMILY, items: [item("A1", "Accessoire", "rv-none")] };
  const out = lookUp(["mixte"], () => one, () => null, () => "Sur devis", () => null);
  assert.deepEqual(out.found[0].single.axes, [{ label: "Type", value: "Accessoire" }]);
  assert.deepEqual(out.found[0].single.variant_axes, { type: "Accessoire", dimension: "rv-none" }, "la clé d'axes envoyée au serveur reste exacte (C0 exige une valeur pour chaque axe)");
});
