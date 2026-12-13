// E7 (V5, lot PRODUIT) — lecture des articles d'une famille pour le comparateur par configuration et le studio : même projection que la fiche, paliers du serveur,
// caractéristiques publiques seulement, aucune donnée interne. Fonctions pures ; familles et montants inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buyBoxItem, familyItems, lookUpItems, parseItemsSlugs, publicCharacteristics, ITEMS_LOOKUP_MAX } from "../../lib/site-catalog/family-lookup.ts";

const reserved = (label) => label.startsWith("Filtre : ") || ["pastille", "teinte", "reflet"].includes(label.trim().toLowerCase());
const item = (key, axes, extra = {}) => ({
  public_item_key: key, public_family_key: "PF-1", variant_axes: axes, public_media_refs: [], windows: [{ rate_id: "interne", unit_amount: "1.00" }], ...extra,
});
const family = {
  public_family_key: "PF-1", slug: "banc-invente", name: "Banc inventé", description_short: "", description_long: "", primary_category_key: "c", secondary_category_keys: [],
  image_main_sha256: "f".repeat(64), delivery_delay: "3 semaines",
  axes: [{ axis_key: "longueur", label: "Longueur" }, { axis_key: "type", label: "Type" }, { axis_key: "accessoire", label: "Accessoire" }],
  characteristics: [{ label: "Matière", value: "Acier" }, { label: "Poids", value: "20 kg" }, { label: "Pastille", value: "Rouge" }, { label: "Filtre : Longueur", value: "120" }, { label: "Garantie", value: " " }],
  items: [
    item("PI-B120", { longueur: "120", type: "Produit", accessoire: "rv-none" }, { public_media_refs: ["f".repeat(64), "a".repeat(64)], characteristics: [{ label: "Poids", value: "18 kg" }, { label: "Teinte", value: "RAL 3020" }, { label: "Assise", value: "Bois" }] }),
    item("PI-B180", { longueur: "180", type: "Produit", accessoire: "rv-none" }, { pack: { paid_units: 10, free_units: 2 } }),
    item("PI-ACC", { longueur: "rv-none", type: "Accessoire", accessoire: "Accoudoir" }),
  ],
};
const projection = {
  rowsOf: (i) => [{ tier_quantity: 1, selected: true, unit_amount: i.public_item_key === "PI-B120" ? "198.00" : "212.00" }],
  drawnOf: (i) => (i.public_item_key === "PI-B120" ? { pastille: "Rouge" } : {}),
  reserved,
};

test("E7 : un article a exactement la forme de la fiche (axes montrés, images, pastille, paliers du serveur), sans fenêtre de prix ni champ interne", () => {
  const a = buyBoxItem(family, family.items[0], projection);
  assert.deepEqual(a, {
    public_item_key: "PI-B120", variant_axes: { longueur: "120", type: "Produit", accessoire: "rv-none" },
    axes: [{ label: "Longueur", value: "120" }, { label: "Type", value: "Produit" }],
    image_sha256: "f".repeat(64), own_image_sha256: "a".repeat(64), pastille: "Rouge",
    rows: [{ tier_quantity: 1, selected: true, unit_amount: "198.00" }],
  });
  const b = buyBoxItem(family, family.items[2], projection);
  assert.deepEqual(b.axes, [{ label: "Type", value: "Accessoire" }, { label: "Accessoire", value: "Accoudoir" }], "« rv-none » n'est jamais un axe montré");
  assert.equal(b.image_sha256, null);
  assert.equal(b.own_image_sha256, null);
});

test("E7 B16 : caractéristiques publiques = famille puis article qui l'emporte à libellé égal ; jamais Pastille, Teinte, Reflet, « Filtre : … » ni valeur vide", () => {
  assert.deepEqual(publicCharacteristics(family, family.items[0], reserved), [
    { label: "Matière", value: "Acier" }, { label: "Poids", value: "18 kg" }, { label: "Assise", value: "Bois" },
  ]);
  assert.deepEqual(publicCharacteristics(family, family.items[1], reserved), [{ label: "Matière", value: "Acier" }, { label: "Poids", value: "20 kg" }]);
  assert.deepEqual(publicCharacteristics({ ...family, characteristics: undefined }, item("PI-X", {}), reserved), [], "catalogue v1 : aucune caractéristique, jamais une erreur");
});

test("E7 : la famille lue porte son schéma, son ouverture déterministe, son délai, et chaque article ses caractéristiques et son lot X+Y", () => {
  const read = familyItems(family, { ...projection, schema: [{ axis: "longueur", label: "Longueur", values: ["120", "180"] }], openingKey: "PI-B120" });
  assert.deepEqual(Object.keys(read).sort(), ["delivery_delay", "image_sha256", "items", "name", "opening_key", "schema", "slug"]);
  assert.equal(read.slug, "banc-invente");
  assert.equal(read.opening_key, "PI-B120");
  assert.equal(read.delivery_delay, "3 semaines");
  assert.deepEqual(read.items.map((i) => i.public_item_key), ["PI-B120", "PI-B180", "PI-ACC"], "tous les articles publiés, accessoires compris (le client les sépare avec splitAccessories)");
  assert.deepEqual(read.items[1].pack, { paid_units: 10, free_units: 2 });
  assert.equal("pack" in read.items[0], false);
  assert.deepEqual(read.items[0].characteristics.map((c) => c.label), ["Matière", "Poids", "Assise"]);
  for (const i of read.items) {
    assert.deepEqual(Object.keys(i).filter((k) => !["public_item_key", "variant_axes", "axes", "image_sha256", "own_image_sha256", "pastille", "teinte", "reflet", "rows", "characteristics", "pack"].includes(k)), [], "aucun champ en plus");
  }
  assert.equal(JSON.stringify(read).includes("interne"), false, "les fenêtres de prix ne sortent jamais");
  assert.equal(familyItems({ ...family, delivery_delay: "  " }, { ...projection, schema: [], openingKey: undefined }).delivery_delay, null);
  assert.equal(familyItems({ ...family, image_main_sha256: "" }, { ...projection, schema: [], openingKey: undefined }).image_sha256, null);
});

test("E7 : 4 familles au plus par lecture, slugs validés et dédoublonnés, ordre gardé, inconnus rendus à part", () => {
  assert.equal(ITEMS_LOOKUP_MAX, 4);
  assert.deepEqual(parseItemsSlugs("a,b,a,../x,c,d,e,f"), ["a", "b", "c", "d"]);
  assert.deepEqual(parseItemsSlugs(null), []);
  const db = { a: { ...family, slug: "a" }, c: { ...family, slug: "c" } };
  const out = lookUpItems(["c", "zzz", "a"], (s) => db[s] ?? null, (f) => ({ slug: f.slug }));
  assert.deepEqual(out, { found: [{ slug: "c" }, { slug: "a" }], missing: ["zzz"] });
});
