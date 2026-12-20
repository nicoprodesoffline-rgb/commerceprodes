// A3 site-accessoires : les accessoires d'une famille mixte ne comptent pas comme des variantes (carte produit, « Ma sélection », comparateur), comme sur la
// fiche (`splitAccessories`, aucune règle nouvelle). Données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { lookUp } from "../../lib/site-catalog/family-lookup.ts";
import * as choice from "../../lib/site-catalog/variant-choice.ts";

const module_ = { exports: {} };
const code = ts.transpileModule(readFileSync(new URL("../../components/site/catalog-views.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
new Function("require", "module", "exports", code)((name) => (name === "@/lib/site-catalog/variant-choice" ? choice : {}), module_, module_.exports);
const { familyCard } = module_.exports;

const axes = [{ axis_key: "type", label: "Type" }, { axis_key: "longueur", label: "Longueur" }, { axis_key: "accessoire", label: "Accessoire" }];
const item = (key, type, longueur, accessoire) => ({ public_item_key: key, variant_axes: { type, longueur, accessoire } });
const product = (key, longueur) => item(key, "Produit", longueur, "rv-none");
const accessory = (key, name) => item(key, "Accessoire", "rv-none", name);
const family = (items) => ({ slug: "banc", name: "Banc Exemple", description_short: "d", image_main_sha256: "", axes, items });
const read = (f) => lookUp(["banc"], () => f, () => null, () => "Sur devis", () => null).found[0];

test("carte produit : seuls les articles du produit sont comptés", () => {
  assert.equal(familyCard(family([product("P1", "120 cm"), product("P2", "180 cm"), accessory("A1", "Housse"), accessory("A2", "Fixation")])).variantCount, 2);
  assert.equal(familyCard(family([product("P1", "120 cm"), accessory("A1", "Housse")])).variantCount, 1);
});

test("« Ma sélection » : un produit et ses accessoires se lit comme un article unique, sans l'axe Type ni l'axe Accessoire", () => {
  const one = read(family([accessory("A1", "Housse"), product("P1", "120 cm")]));
  assert.equal(one.variantCount, 1);
  assert.equal(one.reference, "P1");
  assert.deepEqual(one.single, { public_item_key: "P1", variant_axes: { type: "Produit", longueur: "120 cm", accessoire: "rv-none" }, axes: [{ label: "Longueur", value: "120 cm" }] });
  assert.deepEqual(one.axes, ["Longueur"]);
});

test("plusieurs articles du produit : compte sans les accessoires, pas d'article unique", () => {
  const two = read(family([product("P1", "120 cm"), product("P2", "180 cm"), accessory("A1", "Housse")]));
  assert.equal(two.variantCount, 2);
  assert.equal(two.single, null);
  assert.equal(two.reference, null);
});

test("sans accessoire, ou famille faite des seuls accessoires : rien ne change", () => {
  assert.equal(familyCard(family([product("P1", "120 cm"), product("P2", "180 cm")])).variantCount, 2);
  const only = family([accessory("A1", "Housse"), accessory("A2", "Fixation")]);
  assert.equal(familyCard(only).variantCount, 2);
  assert.deepEqual(read(only).axes, ["Type", "Longueur", "Accessoire"]);
});
