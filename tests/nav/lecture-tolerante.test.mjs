// Lecture tolérante du catalogue (arbitrages a-868bab et a-321388, règle Owner, DF-1844 : une famille non conforme est mise de côté, le reste
// est servi). Documents INVENTÉS, bâtis en mémoire à partir de la fixture v2 du contrat (dépôt public).
// L1 : la photo d'origine d'un média qui a des dérivés n'est plus jugée sur sa taille (seuls les dérivés sont servis) ; dérivé > 20 Mo,
//      média sans dérivé > 20 Mo et original > 30 Mo restent refusés.
// L2 : une famille fautive (règle family.*, item.*, window.*, ou média qu'elle référence) est mise de côté, le reste est servi ;
//      enveloppe, couverture, catégories, compteurs, registre d'identité, listes absentes, version inconnue ou zéro famille : catalogue indisponible.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "./load-ts.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const view = load("lib/site-catalog/v1-view.ts");
const snap = load("c0/ts/src/snapshot.ts");
const biz = load("c0/ts/src/business.ts");
const identity = load("c0/ts/src/identity.ts");

const MO = 1024 * 1024;
const NOW = "2026-12-18T10:00:00Z";
const base = JSON.parse(readFileSync(path.join(root, "c0v2/fixtures/documents/V2_CATALOGUE/snapshot_v2_ready.json"), "utf8"));
const tpl = base.families.find((f) => f.items.length === 1 && f.items[0].public_sell_price_windows.length > 0);
const sha = (text) => createHash("sha256").update(text).digest("hex");
const familyKey = (n) => identity.makeKey("family", 1000 + n);
const itemKey = (n) => identity.makeKey("item", 5000 + n);

/** Document v2 inventé de la forme de la génération 76 : n familles d'un article, chacune avec sa photo d'origine et un dérivé servi. */
function makeDoc(n, edit = () => {}) {
  const doc = structuredClone(base);
  doc.families = [];
  doc.media_refs = doc.media_refs.filter((m) => doc.categories.some((c) => c.image_sha256 === m.sha256));
  for (let i = 1; i <= n; i += 1) {
    const family = structuredClone(tpl);
    family.public_family_key = familyKey(i);
    family.slug = `famille-inventee-${i}`;
    family.image_main_sha256 = sha(`origine-${i}`);
    family.items[0].public_item_key = itemKey(i);
    family.items[0].public_media_refs = [];
    doc.families.push(family);
    doc.media_refs.push({ alt: null, derivatives: [{ height: 240, mime: "image/webp", sha256: sha(`derive-${i}`), size: 48, width: 320 }], mime: "image/jpeg", public_name: null, sha256: sha(`origine-${i}`), size: 12 * MO });
  }
  doc.manifest_counts = { families: n, items: n, media: doc.media_refs.length };
  edit(doc);
  return doc;
}
const mediaOf = (doc, i) => doc.media_refs.find((m) => m.sha256 === sha(`origine-${i}`));
const keysOf = (doc) => doc.families.map((f) => f.public_family_key);
function deepFreeze(value) {
  if (value && typeof value === "object") { for (const child of Object.values(value)) deepFreeze(child); Object.freeze(value); }
  return value;
}
const priceOf = (doc, key) => biz.selectPriceIn(new biz.Generation({ snapshot: view.asV1(doc), status: "ACTIVE" }), key, {}, 1, NOW);

test("L1 — forme de la 76 : photo d'origine de 26 Mo avec dérivés ≤ 20 Mo → acceptée, rien de côté, seul le dérivé est servi", () => {
  const doc = makeDoc(480, (d) => { mediaOf(d, 77).size = 26 * MO; });
  const read = view.tolerantRead(doc);
  assert.equal(read.ok, true);
  assert.deepEqual(read.setAside, []);
  assert.equal(read.doc.families.length, 480);
  assert.equal(snap.shapeProblem(view.asV1(doc)), null, "la vue v1 passe la forme du contrat v1 gelé");
  const served = view.servedIndex(read.doc);
  assert.equal(served.has(sha("derive-77")), true, "le dérivé est servi");
  assert.equal(served.has(sha("origine-77")), false, "l'original n'est jamais servi");
  assert.equal(priceOf(doc, itemKey(77)).selection?.public_item_key, itemKey(77), "l'article a son prix");
});

for (const [label, edit] of [
  ["photo d'origine de 31 Mo (au-delà de la limite v2)", (d) => { mediaOf(d, 77).size = 31 * MO; }],
  ["dérivé de 21 Mo", (d) => { mediaOf(d, 77).derivatives[0].size = 21 * MO; }],
  ["média sans dérivé de 21 Mo", (d) => { Object.assign(mediaOf(d, 77), { derivatives: [], mime: "image/png", size: 21 * MO }); }],
]) {
  test(`L1 — ${label} : toujours refusé (media.size), sa famille est mise de côté, les 479 autres servies`, () => {
    const doc = makeDoc(480, edit);
    const read = view.tolerantRead(doc);
    assert.equal(read.ok, true);
    assert.deepEqual(read.setAside, [{ family_key: familyKey(77), public_item_keys: [itemKey(77)], rule: "media.size" }]);
    assert.equal(read.doc.families.length, 479);
    assert.equal(keysOf(read.doc).includes(familyKey(77)), false);
  });
}

test("L1 — limites exactes : média sans dérivé de 20 Mo et dérivé de 20 Mo acceptés, original de 30 Mo avec dérivés accepté", () => {
  const doc = makeDoc(3, (d) => {
    Object.assign(mediaOf(d, 1), { derivatives: [], mime: "image/png", size: 20 * MO });
    mediaOf(d, 2).derivatives[0].size = 20 * MO;
    mediaOf(d, 3).size = 30 * MO;
  });
  assert.deepEqual(view.tolerantRead(doc).setAside, []);
  assert.equal(snap.shapeProblem(view.asV1(doc)), null);
});

test("L2 — 480 familles dont 1 fautive (fenêtre de prix) : 479 servies, 1 mise de côté avec son motif ; prix refusé sur l'article écarté, servi ailleurs", () => {
  const doc = makeDoc(480, (d) => { d.families[199].items[0].public_sell_price_windows[0].tax_basis_or_status = "TTC"; });
  const read = view.tolerantRead(doc);
  assert.equal(read.ok, true);
  assert.deepEqual(read.setAside, [{ family_key: familyKey(200), public_item_keys: [itemKey(200)], rule: "window.tax_basis_or_status" }]);
  assert.equal(read.doc.families.length, 479);
  assert.equal(read.doc.contract_version, "site_snapshot.v2", "le document servi garde sa version (affichage v2 entier)");
  // Les médias qu'elle seule utilisait ne sont plus servis ; ceux des catégories et des autres familles le restent.
  assert.equal(read.doc.media_refs.some((m) => m.sha256 === sha("origine-200")), false);
  assert.equal(view.servedIndex(read.doc).has(sha("derive-200")), false);
  assert.equal(view.servedIndex(read.doc).has(sha("derive-201")), true);
  assert.equal(read.doc.media_refs.some((m) => m.sha256 === base.categories[0].image_sha256), true);
  // Prix : uniquement sur ce qui est servi (la vue v1 lue par les prix, le panier, le devis et la commande est celle du document servi).
  const refused = priceOf(doc, itemKey(200));
  assert.equal(refused.selection, null, "jamais un prix pour un article mis de côté");
  assert.deepEqual(refused.error_codes, ["ITEM_NOT_PUBLISHED"]);
  assert.equal(priceOf(doc, itemKey(201)).selection?.public_item_key, itemKey(201));
  assert.equal(priceOf(read.doc, itemKey(200)).selection, null, "même verdict depuis le document servi");
  // Le document reçu n'est pas modifié.
  assert.equal(doc.families.length, 480);
});

test("L2 — la liste des mises de côté est triée par family_key, une entrée par famille, article(s) compris", () => {
  const doc = makeDoc(10, (d) => {
    d.families[8].name = "";                                         // family.name
    d.families[2].items[0].status = "DRAFT";                         // item.status
    d.families[2].items.push({ ...structuredClone(d.families[2].items[0]), public_item_key: itemKey(90), status: "READY" });
  });
  const read = view.tolerantRead(doc);
  assert.deepEqual(read.setAside, [
    { family_key: familyKey(3), public_item_keys: [itemKey(3), itemKey(90)].sort(), rule: "item.status" },
    { family_key: familyKey(9), public_item_keys: [itemKey(9)], rule: "family.name" },
  ]);
  assert.equal(read.doc.families.length, 8, "jamais un article seul retiré : la famille entière");
});

test("L2 — clé de famille illisible : family_key null, en dernier ; seules les clés d'article lisibles sont gardées, triées et uniques (contrat site_events.publication.v1 §3)", () => {
  const doc = makeDoc(4, (d) => {
    d.families[0].public_family_key = "PF-illisible";                 // family.public_family_key
    d.families[0].items.push({ ...structuredClone(d.families[0].items[0]), public_item_key: "PI-illisible" });
    d.families[2].name = "";                                         // family.name
  });
  const read = view.tolerantRead(doc);
  assert.deepEqual(read.setAside, [
    { family_key: familyKey(3), public_item_keys: [itemKey(3)], rule: "family.name" },
    { family_key: null, public_item_keys: [itemKey(1)], rule: "family.public_family_key" },
  ]);
});

test("L2 — deux familles fautives avec la même clé (revue QA, P3-b) : UNE entrée, clés d'article réunies triées, première règle en échec dans l'ordre du document", () => {
  const doc = makeDoc(4, (d) => {
    d.families[1].name = "";                                         // family.name, la première dans l'ordre du document
    d.families[3].public_family_key = familyKey(2);                  // même clé que la famille 2
    d.families[3].items[0].status = "DRAFT";                         // item.status
  });
  const read = view.tolerantRead(doc);
  assert.deepEqual(read.setAside, [{ family_key: familyKey(2), public_item_keys: [itemKey(2), itemKey(4)].sort(), rule: "family.name" }]);
  assert.equal(read.doc.families.length, 2);
});

test("L2 — un média fautif partagé met de côté CHAQUE famille qui le référence ; un média fautif que personne ne référence est retiré sans entrer dans la liste", () => {
  const doc = makeDoc(6, (d) => {
    mediaOf(d, 2).size = 31 * MO;
    d.families[4].items[0].public_media_refs = [sha("origine-2")];   // la famille 5 référence aussi le média fautif
    d.media_refs.push({ alt: null, derivatives: [], mime: "image/png", public_name: null, sha256: sha("orphelin"), size: 25 * MO });
  });
  const read = view.tolerantRead(doc);
  assert.deepEqual(read.setAside.map((s) => [s.family_key, s.rule]), [[familyKey(2), "media.size"], [familyKey(5), "media.size"]]);
  assert.equal(read.doc.media_refs.some((m) => m.sha256 === sha("orphelin")), false, "orphelin fautif retiré");
  assert.deepEqual(read.droppedMedia, [{ sha256: sha("orphelin"), rule: "media.size", referenced_by: "none" }]);
  assert.equal(snap.shapeProblem(view.asV1(doc)), null);
});

test("L2 — image de rubrique fautive (revue QA, P3-a) : retirée, comptée « référencée par une rubrique », la rubrique reste servie sans elle (jamais ses octets)", () => {
  const rubric = base.categories.find((c) => c.image_sha256);
  const doc = makeDoc(3, (d) => { Object.assign(d.media_refs.find((m) => m.sha256 === rubric.image_sha256), { derivatives: [], mime: "image/png", size: 21 * MO }); });
  const read = view.tolerantRead(doc);
  assert.equal(read.ok, true, "ne bloque pas le document");
  assert.deepEqual(read.setAside, []);
  assert.deepEqual(read.droppedMedia, [{ sha256: rubric.image_sha256, rule: "media.size", referenced_by: "category" }]);
  const served = read.doc.categories.find((c) => c.category_key === rubric.category_key);
  assert.equal(served.image_sha256, null, "la rubrique ne désigne plus l'image retirée");
  assert.equal(view.servedIndex(read.doc).has(rubric.image_sha256), false, "aucun octet servi");
  assert.equal(doc.categories.find((c) => c.category_key === rubric.category_key).image_sha256, rubric.image_sha256, "le document reçu n'est pas modifié");
  const { rubricImage } = load("lib/site-catalog/rubric-image.ts");
  assert.deepEqual(rubricImage(served.image_sha256, []), null, "rubrique sans famille illustrée : affichée sans image");
  assert.deepEqual(rubricImage(served.image_sha256, [{ image_main_sha256: sha("origine-1") }]), { sha256: sha("origine-1"), source: "automatic" }, "sinon l'image automatique (CA-6), jamais l'image retirée");
});

test("L2 — image de rubrique fautive AUSSI utilisée par une famille écartée (revue QA, P3-a bis) : la rubrique ne la désigne plus non plus", () => {
  const rubric = base.categories.find((c) => c.image_sha256);
  const doc = makeDoc(3, (d) => {
    Object.assign(d.media_refs.find((m) => m.sha256 === rubric.image_sha256), { derivatives: [], mime: "image/png", size: 21 * MO });
    d.families[1].items[0].public_media_refs = [rubric.image_sha256];   // la famille 2 la référence aussi : elle est écartée
  });
  const read = view.tolerantRead(doc);
  assert.equal(read.ok, true);
  assert.deepEqual(read.setAside.map((s) => [s.family_key, s.rule]), [[familyKey(2), "media.size"]]);
  const served = read.doc.categories.find((c) => c.category_key === rubric.category_key);
  assert.equal(served.image_sha256, null, "jamais une rubrique qui désigne une image non servie");
  assert.equal(view.servedIndex(read.doc).has(rubric.image_sha256), false);
  assert.deepEqual(read.droppedMedia, [{ sha256: rubric.image_sha256, rule: "media.size", referenced_by: "category" }], "comptée « rubrique » au journal");
});

test("L2 — un média sain partagé avec une famille écartée reste servi pour les autres", () => {
  const doc = makeDoc(3, (d) => {
    d.families[0].items[0].public_media_refs = [sha("origine-2")];
    d.families[0].slug = "Majuscules interdites";                     // family.slug
  });
  const read = view.tolerantRead(doc);
  assert.deepEqual(read.setAside.map((s) => s.rule), ["family.slug"]);
  assert.equal(read.doc.media_refs.some((m) => m.sha256 === sha("origine-2")), true);
});

test("L2 — registre d'identité intact : une clé remplacée par un article écarté reste « remplacée », jamais un prix", () => {
  const old = itemKey(300);
  const doc = makeDoc(3, (d) => {
    d.families[1].items[0].public_sell_price_windows[0].currency = "USD";
    d.identity_registry = [{ public_item_key: old, status: "SUPERSEDED", superseded_by: itemKey(2) }];
  });
  const read = view.tolerantRead(doc);
  assert.deepEqual(read.doc.identity_registry, doc.identity_registry);
  const r = priceOf(doc, old);
  assert.equal(r.selection, null);
  assert.deepEqual(r.error_codes, ["ITEM_SUPERSEDED"]);
});

for (const [label, edit, rule] of [
  ["enveloppe invalide", (d) => { d.scope = "autre"; }, "envelope.scope"],
  ["couverture invalide", (d) => { d.coverage.ready_count = -1; }, "coverage.counts"],
  ["catégorie invalide", (d) => { d.categories[0].name = ""; }, "category.name"],
  ["compteurs invalides", (d) => { d.manifest_counts = { families: 1 }; }, "manifest_counts.keys"],
  ["registre d'identité invalide", (d) => { d.identity_registry = [{ public_item_key: itemKey(1), status: "GONE", superseded_by: null }]; }, "registry.status"],
  ["« families » n'est pas une liste", (d) => { d.families = {}; }, "families"],
  ["« media_refs » n'est pas une liste", (d) => { d.media_refs = null; }, "media_refs"],
  ["version inconnue", (d) => { d.contract_version = "site_snapshot.v9"; }, "contract_version"],
  ["toutes les familles fautives", (d) => { for (const f of d.families) f.name = ""; }, "families.none_served"],
]) {
  test(`L2 — ${label} : catalogue indisponible (aucune famille servie, la génération entière est refusée)`, () => {
    const doc = makeDoc(4, edit);
    const read = view.tolerantRead(doc);
    assert.equal(read.ok, false);
    assert.equal(read.rule, rule);
    assert.throws(() => new biz.Generation({ snapshot: view.asV1(doc), status: "ACTIVE" }), "C0 refuse : CATALOG_UNAVAILABLE côté site, aucune autre génération servie");
  });
}

test("L2 — document v1 : même règle (la famille fautive est écartée, le reste servi)", () => {
  const v1 = JSON.parse(readFileSync(path.join(root, "c0/fixtures/documents/F_GMCE_VARIANTS/snapshot_s1.json"), "utf8"));
  assert.equal(v1.contract_version, "site_snapshot.v1");
  const twin = structuredClone(v1.families[0]);                       // seconde famille inventée, saine
  twin.public_family_key = familyKey(400);
  twin.slug = "famille-inventee-v1";
  twin.items.forEach((item, k) => { item.public_item_key = itemKey(400 + k); });
  v1.families.push(twin);
  v1.families[0].items[0].public_sell_price_windows[0].currency = "USD";
  const read = view.tolerantRead(v1);
  assert.deepEqual(read.setAside.map((s) => [s.family_key, s.rule]), [[v1.families[0].public_family_key, "window.currency"]]);
  assert.equal(snap.shapeProblem(view.asV1(v1)), null);
});

test("document sain : rendu tel quel (même objet), lecture mémorisée pour un document gelé, vue v1 idempotente", () => {
  const doc = deepFreeze(makeDoc(5));                                 // un document servi est vérifié puis gelé en profondeur
  const read = view.tolerantRead(doc);
  assert.equal(read.doc, doc);
  assert.equal(view.tolerantRead(doc), read);
  assert.equal(snap.shapeProblem(view.asV1(view.asV1(doc))), null);
});
