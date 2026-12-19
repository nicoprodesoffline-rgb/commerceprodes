// E7 (V5, lot PRODUIT) — lecture des articles d'une famille pour le comparateur par configuration et le studio : même projection que la fiche, paliers du serveur,
// caractéristiques publiques seulement, aucune donnée interne. Fonctions pures ; familles et montants inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buyBoxItem, familyItems, lookUpItems, parseItemsSlugs, publicCharacteristics, ITEMS_LOOKUP_MAX } from "../../lib/site-catalog/family-lookup.ts";
import { load } from "./load-ts.mjs";

// Le parseur C0 tel que le site le lit (fixture-source.ts) ; chargé par transpilation (il porte des propriétés de paramètre).
const { parseBytes, utf8 } = load("c0/ts/src/jsonc.ts");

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
  rowsOf: (i) => [{ tier_quantity: 1, selected: true, unit_amount: i.public_item_key === "PI-B120" ? "198.00" : "212.00", validity_label: "du 01/12/2026 au 31/12/2026 exclu" }],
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
  }, "les paliers sans leur date de validité");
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

/** La règle de React pour les props d'un composant client (isSimpleObject) : tout objet a Object.prototype ; un prototype nul fait échouer la page entière. */
function plainProps(value, where) {
  if (Array.isArray(value)) return value.forEach((v, n) => plainProps(v, `${where}[${n}]`));
  if (value === null || typeof value !== "object") return;
  assert.equal(Object.getPrototypeOf(value), Object.prototype, `${where} : objet ordinaire attendu (React refuse un prototype nul en props d'un composant client)`);
  for (const [key, v] of Object.entries(value)) plainProps(v, `${where}.${key}`);
}

test("P0 (EC, 13/12, digest 4021152921) : lu par le parseur C0 (objets à prototype nul), le catalogue sort de la projection de la fiche et de E7 en objets ordinaires", () => {
  const parsed = parseBytes(utf8(JSON.stringify(family)), 1 << 20);
  assert.equal(Object.getPrototypeOf(parsed.characteristics[0]), null, "le parseur C0 rend bien des objets à prototype nul (la cause)");
  assert.equal(Object.getPrototypeOf(parsed.items[0].variant_axes), null);
  for (const it of parsed.items) {
    const characteristics = publicCharacteristics(parsed, it, reserved);
    assert.ok(characteristics.every((c) => Object.getPrototypeOf(c) === Object.prototype), `${it.public_item_key} : caractéristiques copiées`);
    // Même assemblage que la page famille (app/famille/[slug]/page.tsx) : projection de la fiche, puis caractéristiques publiques.
    plainProps({ ...buyBoxItem(parsed, it, projection), characteristics }, `items[${it.public_item_key}]`);
  }
  assert.deepEqual(publicCharacteristics(parsed, parsed.items[0], reserved), [
    { label: "Matière", value: "Acier" }, { label: "Poids", value: "18 kg" }, { label: "Assise", value: "Bois" },
  ], "même contenu qu'avec des objets ordinaires");
  plainProps(familyItems(parsed, { ...projection, schema: [], openingKey: undefined }), "E7");
});

test("E7 : la famille lue porte son schéma, son ouverture déterministe, son délai, et chaque article son lot X+Y ; ses caractéristiques seulement si la règle des libellés réservés est donnée", () => {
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
  const { reserved: _rule, ...withoutRule } = projection;
  assert.equal(familyItems(family, { ...withoutRule, schema: [], openingKey: undefined }).items.some((i) => "characteristics" in i), false, "sans la règle : aucune caractéristique");
  assert.equal(familyItems({ ...family, delivery_delay: "  " }, { ...projection, schema: [], openingKey: undefined }).delivery_delay, null);
  assert.equal(familyItems({ ...family, image_main_sha256: "" }, { ...projection, schema: [], openingKey: undefined }).image_sha256, null);
});

test("E7 (contrôle G) : aucune date de fenêtre de prix ne sort, ni de la lecture ni de la fiche (C0 v2 : jamais de date de fin de promotion)", () => {
  const a = buyBoxItem(family, family.items[0], projection);
  assert.equal(a.rows.some((r) => "validity_label" in r), false);
  const read = familyItems(family, { ...projection, schema: [], openingKey: undefined });
  assert.equal(JSON.stringify(read).includes("2026"), false, "aucune date");
});

test("E7 : 4 familles au plus par lecture, slugs validés et dédoublonnés, ordre gardé, inconnus rendus à part", () => {
  assert.equal(ITEMS_LOOKUP_MAX, 4);
  assert.deepEqual(parseItemsSlugs("a,b,a,../x,c,d,e,f"), ["a", "b", "c", "d"]);
  assert.deepEqual(parseItemsSlugs(null), []);
  const db = { a: { ...family, slug: "a" }, c: { ...family, slug: "c" } };
  const out = lookUpItems(["c", "zzz", "a"], (s) => db[s] ?? null, (f) => ({ slug: f.slug }));
  assert.deepEqual(out, { found: [{ slug: "c" }, { slug: "a" }], missing: ["zzz"] });
});

// La route, appelée directement (sans serveur), avec un catalogue inventé : mêmes gardes que /api/site/families.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function loadRoute(file, stubs) {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("require", "module", "exports", code)((name) => {
    if (name in stubs) return stubs[name];
    if (name.startsWith("@/") || name.startsWith(".")) {
      const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(file), name);
      const found = [`${base}.ts`, `${base}.tsx`, ...(base.endsWith(".ts") ? [base] : [])].find((f) => existsSync(f));
      assert.ok(found, name);
      return loadRoute(found, stubs);
    }
    return require(name);
  }, module, module.exports);
  return module.exports;
}

test("E7 route : 200 dans l'ordre demandé, 4 au plus, inconnus à part ; 503 sans catalogue ou sans horloge ; 429 après 120 lectures, réponse échappée", async () => {
  let catalog = { familyBySlug: (s) => (s === "banc-invente" ? family : null), c0Generation: {} };
  let clock = () => "2026-12-13T18:00:00Z";
  const asked = [];
  const { GET } = loadRoute(path.join(root, "app/api/site/families/items/route.ts"), {
    "@/lib/site-catalog/page": { catalogOrNull: async () => catalog },
    "@/lib/site-catalog/clock": { serverNowUtc: () => clock() },
    "@/lib/site-catalog/view": {
      priceRows: (generation, item, now) => { asked.push([generation === catalog.c0Generation, item.public_item_key, now]); return [{ tier_quantity: 1, selected: true, unit_amount: "1.00", validity_label: "dès le 01/12/2026, sans fin publiée" }]; },
      selectorAxes: (f) => f.axes.map((a) => ({ axis: a.axis_key, label: a.label, values: [] })),
    },
  });
  process.env.SITE_TRUSTED_PROXY_HOPS = "1"; // l'adresse du visiteur est lue dans l'en-tête posé par le frontal (comme le test des routes de lecture)
  const req = (slugs, ip = "192.0.2.10") => new Request(`http://example.test/api/site/families/items?slugs=${slugs}`, { headers: { "x-forwarded-for": ip } });
  let res = await GET(req("zzz,banc-invente,a,b,c"));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control"), /no-store/);
  const body = await res.json();
  assert.deepEqual(body.missing, ["zzz", "a", "b"], "4 slugs lus au plus : « c » est ignoré");
  assert.equal(body.families.length, 1);
  assert.equal(body.families[0].opening_key, "PI-B120", "ouverture sur le produit principal, jamais l'accessoire");
  // B16 (décision de l'Owner du 13/12, « champs publics seulement ») : caractéristiques publiques, même filtre que la recherche, rien d'interne.
  assert.deepEqual(body.families[0].items.map((i) => i.characteristics.map((c) => c.label)), [["Matière", "Poids", "Assise"], ["Matière", "Poids"], ["Matière", "Poids"]]);
  for (const reserved of ["Pastille", "Teinte", "Filtre : Longueur", "Garantie"]) assert.equal(JSON.stringify(body).includes(`"${reserved}"`), false, `${reserved} n'est jamais publié`);
  assert.equal(JSON.stringify(body).includes("validity_label"), false, "contrôle G : aucune date de fenêtre de prix");
  assert.equal(body.families[0].items[0].pastille, "Rouge", "la « Pastille » de la famille dessine la pastille de l'article (drawnOf), sans être une caractéristique");
  assert.ok(asked.every(([sameGeneration, , now]) => sameGeneration && now === "2026-12-13T18:00:00Z"), "paliers de la génération servie, à l'instant serveur");
  catalog = null;
  res = await GET(req("banc-invente", "192.0.2.11"));
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { families: [], missing: [], unavailable: true });
  catalog = { familyBySlug: () => null, c0Generation: {} };
  clock = () => { throw new Error("horloge"); };
  assert.equal((await GET(req("banc-invente", "192.0.2.12"))).status, 503);
  clock = () => "2026-12-13T18:00:00Z";
  for (let i = 0; i < 120; i++) assert.equal((await GET(req("a", "192.0.2.13"))).status, 200);
  const limited = await GET(req("a", "192.0.2.13"));
  assert.equal(limited.status, 429);
  assert.match(limited.headers.get("retry-after"), /^[1-9]\d*$/);
  const limitedBody = await limited.text();
  assert.deepEqual(JSON.parse(limitedBody), { families: [], limited: true });
  assert.doesNotMatch(limitedBody, /[<>&]/);
  assert.equal((await GET(req("a", "192.0.2.14"))).status, 200, "autre adresse : autorisée");
  delete process.env.SITE_TRUSTED_PROXY_HOPS;
});

test("vignette d'un article (« ajouté au panier », accessoires) : la vue principale de la famille si la variante la porte, quel que soit l'ordre des images ; C0 les trie par empreinte (snapshot.ts:394-396), cet ordre ne veut rien dire", () => {
  const main = "c".repeat(64);
  const other = "4".repeat(64); // trié avant la principale, comme 67d21e05 avant f8e30dcc (Chaise démo Confort, relevé du 14/12)
  const third = "9".repeat(64);
  const chair = { ...family, image_main_sha256: main, items: [
    item("PI-C1", { longueur: "120", type: "Produit", accessoire: "rv-none" }, { public_media_refs: [other, main] }),
    item("PI-C2", { longueur: "180", type: "Produit", accessoire: "rv-none" }, { public_media_refs: [other, third] }),
    item("PI-C3", { longueur: "rv-none", type: "Accessoire", accessoire: "Accoudoir" }, { public_media_refs: [other, third, main] }),
  ] };
  const [withMain, withoutMain, accessory] = chair.items.map((i) => buyBoxItem(chair, i, projection));
  assert.equal(withMain.image_sha256, main, "la principale, même rangée après une autre image");
  assert.equal(withMain.own_image_sha256, other, "l'image propre reste celle qui n'est pas la principale (focus de la galerie)");
  assert.equal(accessory.image_sha256, main, "même règle pour la vignette d'un accessoire");
  assert.equal(withoutMain.image_sha256, other, "sans la principale dans ses images : sa première image, comme avant");
  assert.equal(buyBoxItem({ ...chair, image_main_sha256: "" }, chair.items[0], projection).image_sha256, other, "principale absente : première image");
  assert.deepEqual(familyItems(chair, { ...projection, schema: [], openingKey: undefined }).items.map((i) => i.image_sha256), [main, other, main], "lecture E7 : même vignette que la fiche");
});
