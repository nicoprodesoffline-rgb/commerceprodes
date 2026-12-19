// Cercle 3 (3.21, 3.22 ; B01 à B04) — l'ordre des familles dans une rubrique, l'ordre des rubriques, le masquage. Fonction pure `buildNavigation`, jeu R-A Bancs (F1, F2, F3), R-B Tables (F4, F5), R-C Corbeilles (vide).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildNavigation } from "../../lib/site-catalog/navigation.ts";

const categories = (extra = {}) => [
  { category_key: "bancs", name: "Bancs", parent_category_key: null, ...(extra.bancs ?? {}) },
  { category_key: "tables", name: "Tables", parent_category_key: null, ...(extra.tables ?? {}) },
  { category_key: "corbeilles", name: "Corbeilles", parent_category_key: null, ...(extra.corbeilles ?? {}) },
];
const fam = (slug, primary, positions) => ({ slug, primary_category_key: primary, secondary_category_keys: [], ...(positions ? { category_positions: positions } : {}) });
const families = (positionsOf = {}) => [fam("f1", "bancs", positionsOf.f1), fam("f2", "bancs", positionsOf.f2), fam("f3", "bancs", positionsOf.f3), fam("f4", "tables"), fam("f5", "tables")];

test("sans place donnée (catalogue v1) : l'ordre du DTO, comme avant", () => {
  const nav = buildNavigation(categories(), families());
  assert.deepEqual(nav.familySlugs("bancs"), ["f1", "f2", "f3"]);
  assert.deepEqual(nav.menu.map((n) => n.key), ["bancs", "tables"], "R-C est vide : absente du menu");
});

test("B01 : F3 mise en tête de R-A : ordre F3, F1, F2", () => {
  const nav = buildNavigation(categories(), families({ f3: [{ category_key: "bancs", position: 1 }], f1: [{ category_key: "bancs", position: 2 }], f2: [{ category_key: "bancs", position: 3 }] }));
  assert.deepEqual(nav.familySlugs("bancs"), ["f3", "f1", "f2"]);
});

test("B01 : une famille sans place dans cette rubrique vient après celles qui en ont une, dans l'ordre du DTO", () => {
  const nav = buildNavigation(categories(), families({ f3: [{ category_key: "bancs", position: 1 }] }));
  assert.deepEqual(nav.familySlugs("bancs"), ["f3", "f1", "f2"]);
});

test("B02 : R-B placée avant R-A : le menu montre R-B avant R-A", () => {
  const nav = buildNavigation(categories({ bancs: { position: 2 }, tables: { position: 1 }, corbeilles: { position: 3 } }), families());
  assert.deepEqual(nav.menu.map((n) => n.key), ["tables", "bancs"]);
});

test("B04 : R-B masquée est absente du menu mais ses familles et sa page restent résolues", () => {
  const nav = buildNavigation(categories({ tables: { hidden: true } }), families());
  assert.deepEqual(nav.menu.map((n) => n.key), ["bancs"]);
  assert.ok(nav.node("tables"), "la page de la rubrique répond");
  assert.deepEqual(nav.familySlugs("tables"), ["f4", "f5"], "ses familles restent accessibles");
});

// A3 arborescence — la recette demande trois niveaux, premier et dernier, et une rubrique masquée en cours de chaîne (jeu inventé).
const arbre = (masquee) => [
  ["mobilier", null, 2], ["voirie", null, 1],
  ["assises", "mobilier", 3], ["tables-ext", "mobilier", 1], ["abris", "mobilier", 2],
  ["chaises", "assises", 2], ["bancs-bois", "assises", 1], ["tabourets", "assises", 3],
  ["barrieres", "voirie", 1],
].map(([category_key, parent_category_key, position]) => ({ category_key, name: category_key, parent_category_key, position, hidden: category_key === masquee }));
const rangees = ["tables-ext", "abris", "chaises", "bancs-bois", "tabourets", "barrieres"].map((key) => fam(`f-${key}`, key));
const cles = (nodes) => nodes.map((n) => n.key);

test("trois niveaux : chaque rang de sœurs suit ses positions, du premier au dernier, et non l'ordre du document", () => {
  const nav = buildNavigation(arbre(), rangees);
  assert.deepEqual(cles(nav.menu), ["voirie", "mobilier"]);
  const [, mobilier] = nav.menu;
  assert.deepEqual(cles(mobilier.children), ["tables-ext", "abris", "assises"]);
  assert.deepEqual(cles(mobilier.children[2].children), ["bancs-bois", "chaises", "tabourets"]);
  assert.deepEqual(cles(nav.visibleChildren("assises")), ["bancs-bois", "chaises", "tabourets"], "même ordre sur la page de la rubrique");
});

test("rubrique intermédiaire masquée : elle et ses sous-rubriques quittent le menu, pages, fil d'Ariane et familles restent", () => {
  const nav = buildNavigation(arbre("assises"), rangees);
  assert.deepEqual(cles(nav.menu[1].children), ["tables-ext", "abris"]);
  assert.deepEqual(cles(nav.visibleChildren("mobilier")), ["tables-ext", "abris"]);
  assert.deepEqual(cles(nav.chain("chaises")), ["mobilier", "assises", "chaises"]);
  assert.deepEqual([...nav.familySlugs("mobilier")].sort(), ["f-abris", "f-bancs-bois", "f-chaises", "f-tables-ext", "f-tabourets"]);
});

// A3 — comparaison site ↔ Factory : document envoyé par le publicateur de la Factory (cas V2_TREE.three_levels_middle_hidden, recopié dans c0v2/).
const emis = JSON.parse(fs.readFileSync(new URL("../../c0v2/fixtures/documents/V2_TREE/snapshot_emitted_tree.json", import.meta.url), "utf8"));

test("arbre Factory à trois niveaux, rubrique intermédiaire masquée : le site garde l'arbre et ne montre au menu que la branche visible", () => {
  const nav = buildNavigation(emis.categories, emis.families);
  const arbre = (nodes) => nodes.map((n) => [n.key, arbre(n.children)]);
  assert.deepEqual(arbre(nav.menu), [["mobilier", [["tables", []]]]]);
  // node() garde l'ordre du document (rien ne l'affiche) : l'arbre entier se compare sans ordre.
  assert.deepEqual(cles(nav.node("mobilier").children).sort(), ["assises", "bureaux", "tables"], "l'arbre entier, rubriques masquée et vide comprises");
  assert.deepEqual(cles(nav.node("assises").children), ["bancs"]);
  assert.deepEqual(cles(nav.chain("bancs")), ["mobilier", "assises", "bancs"]);
  assert.deepEqual(cles(nav.visibleChildren("mobilier")), ["tables"]);
  assert.deepEqual(nav.familySlugs("bancs"), ["banc-d-essai"], "la famille sous la rubrique masquée reste accessible");
  assert.deepEqual([...nav.familySlugs("mobilier")].sort(), ["banc-d-essai", "table-d-essai"]);
});

// Le jeu émis laisse « bureaux » vide, donc hors menu : une famille inventée ici la rend visible ; arbre et positions restent ceux de la Factory.
test("arbre Factory : deux sœurs visibles suivent les positions émises (« tables » avant « bureaux »), contre l'ordre alphabétique du document", () => {
  assert.deepEqual(emis.categories.map((c) => c.category_key).filter((k) => k === "tables" || k === "bureaux"), ["bureaux", "tables"], "le document les range par clé");
  const nav = buildNavigation(emis.categories, [...emis.families, fam("bureau-invente", "bureaux")]);
  assert.deepEqual(cles(nav.menu[0].children), ["tables", "bureaux"]);
  assert.deepEqual(cles(nav.visibleChildren("mobilier")), ["tables", "bureaux"]);
});
