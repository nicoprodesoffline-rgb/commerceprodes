// Suggestions de la recherche V5 (01 §2.3, demande EC du 13/12) : une section « Catégories » (au plus 5, avec leur chemin, et le total) tirée du menu
// publié (rubriques masquées et vides exclues), tolérante aux accents, à la casse et aux espaces ; une référence exacte mène à CET article.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORY_SUGGEST_MAX, categorySuggestionsOf, suggestionsOf } from "../../lib/site-catalog/suggest.ts";
import { buildNavigation } from "../../lib/site-catalog/navigation.ts";

const cat = (category_key, name, parent_category_key = null, extra = {}) => ({ category_key, name, parent_category_key, ...extra });
const fam = (slug, category) => ({ slug, primary_category_key: category, secondary_category_keys: [] });
const categories = [
  cat("urbain", "Mobilier urbain"), cat("bancs", "Bancs et banquettes", "urbain"), cat("bancs-bois", "Bancs en bois", "bancs"),
  cat("corbeilles", "Corbeilles", "urbain"), cat("cachee", "Bancs cachés", "urbain", { hidden: true }), cat("vide", "Bancs vides", "urbain"),
  cat("sport", "Équipements sportifs"), cat("buts", "Buts de football", "sport"),
];
const nav = buildNavigation(categories, [fam("a", "bancs-bois"), fam("b", "corbeilles"), fam("c", "buts"), fam("d", "cachee")]);

test("catégories : chemin complet, accents, casse et espaces pliés ; tous les mots requis ; ordre du menu", () => {
  const { categories: found, total } = categorySuggestionsOf(nav.menu, "  BANCS  ");
  assert.deepEqual(found.map((c) => [c.key, c.path]), [["bancs", ["Mobilier urbain"]], ["bancs-bois", ["Mobilier urbain", "Bancs et banquettes"]]]);
  assert.equal(total, 2);
  assert.equal(found[0].href, "/categorie/bancs");
  assert.deepEqual(categorySuggestionsOf(nav.menu, "equipement sportif").categories.map((c) => c.key), ["sport", "buts"], "sans accent : « Équipements sportifs », et sa sous-rubrique par son chemin");
  assert.deepEqual(categorySuggestionsOf(nav.menu, "urbain bois").categories.map((c) => c.key), ["bancs-bois"], "les mots se cherchent dans tout le chemin");
  assert.deepEqual(categorySuggestionsOf(nav.menu, "  ").categories, []);
});

test("catégories : une rubrique masquée ou vide n'est jamais suggérée, comme dans le menu", () => {
  const keys = categorySuggestionsOf(nav.menu, "bancs").categories.map((c) => c.key);
  assert.ok(!keys.includes("cachee") && !keys.includes("vide"), keys.join(","));
});

test("catégories : au plus 5, le total dit combien il y en a", () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ key: `k${i}`, name: `Banc ${i}`, children: [] }));
  const { categories: found, total } = categorySuggestionsOf(many, "banc");
  assert.equal(CATEGORY_SUGGEST_MAX, 5);
  assert.equal(found.length, 5);
  assert.equal(total, 8);
});

test("référence exacte publiée : la suggestion mène à la fiche ouverte sur CET article ; sinon à la fiche de la famille", () => {
  const family = { slug: "banc-rivage", name: "Banc Rivage", image_main_sha256: "", items: [{ public_item_key: "PI-000000ABC" }, { public_item_key: "PI-000000ABD" }] };
  const text = () => "Sur devis";
  assert.equal(suggestionsOf([family], text, () => null, () => null, "PI-000000ABD")[0].href, "/famille/banc-rivage?article=PI-000000ABD");
  assert.equal(suggestionsOf([family], text, () => null, () => null)[0].href, "/famille/banc-rivage");
  assert.equal(suggestionsOf([family], text, () => null, () => null, "PI-999999ZZZ")[0].href, "/famille/banc-rivage", "clé d'une autre famille : pas d'article inventé");
});
