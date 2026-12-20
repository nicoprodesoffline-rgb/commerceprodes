// Lecture tolérante, de bout en bout sur base de test (mandat EC 18/12, a-868bab / a-321388). Documents INVENTÉS.
// Une génération ACTIVE intègre (octets canoniques, empreinte juste) dont une famille viole la forme v1 : le SITE sert les autres,
// prix refusé sur l'article écarté (chemin des prix, du panier, du devis et de la commande : `asV1` du document actif), journal sans données.
// Une génération illisible dans son ensemble : catalogue indisponible, jamais l'ancienne.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ROOT, newPool, resetDb, testDatabaseUrl } from "./helpers.mjs";
import { load } from "../nav/load-ts.mjs";

const require = createRequire(import.meta.url);
const jsonc = require(join(ROOT, ".bc2-build", "c0/ts/src/jsonc.js"));
const v2snap = require(join(ROOT, ".bc2-build", "c0v2/ts/src/snapshot.js"));
const identity = require(join(ROOT, ".bc2-build", "c0/ts/src/identity.js"));

process.env.SITE_DATABASE_URL = testDatabaseUrl();
const source = load("lib/site-catalog/db-source.ts");
const generation = load("lib/site-db/generation.ts");
const served = load("lib/site-db/select-price.ts");
const poolModule = load("lib/site-db/pool.ts");

const MO = 1024 * 1024;
const NOW = "2026-12-18T10:00:00Z";
const base = JSON.parse(readFileSync(join(ROOT, "c0v2/fixtures/documents/V2_CATALOGUE/snapshot_v2_ready.json"), "utf8"));
const tpl = base.families.find((f) => f.items.length === 1 && f.items[0].public_sell_price_windows.length > 0);
const sha = (text) => createHash("sha256").update(text).digest("hex");
const familyKey = (n) => identity.makeKey("family", 1000 + n);
const itemKey = (n) => identity.makeKey("item", 5000 + n);

function makeDoc(n, sequence, edit) {
  const doc = structuredClone(base);
  doc.catalogue_sequence = sequence;
  doc.publication_id = `pub-lecture-tolerante-${sequence}`;
  doc.families = [];
  doc.media_refs = base.media_refs.filter((m) => base.categories.some((c) => c.image_sha256 === m.sha256));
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
  doc.payload_sha256 = v2snap.payloadSha256(doc);
  return doc;
}

/** Ce que le récepteur écrit à l'activation (INSERT site_generation puis pointeur), sans repasser par lui : la lecture seule est en cause. */
async function activate(pool, doc) {
  const bytes = Buffer.from(jsonc.canonicalBytes(doc));
  await pool.query("UPDATE site_generation SET status = 'SUPERSEDED' WHERE status = 'ACTIVE'");   // comme le récepteur (receiver.ts)
  const g = await pool.query(
    `INSERT INTO site_generation (publication_id, projection_id, scope_key, catalogue_sequence, payload_sha256, snapshot_bytes, snapshot_json,
       transport_json, status, last_result, staged_at, verified_at, activated_at, ack_json, ack_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, convert_from($6, 'UTF8')::jsonb, '{}'::jsonb, 'ACTIVE', '{}'::jsonb, $7, $7, $7, '{}'::jsonb, $8) RETURNING id`,
    [doc.publication_id, doc.projection_id, doc.scope_key, doc.catalogue_sequence, doc.payload_sha256, bytes, NOW, Buffer.from("{}")],
  );
  await pool.query("UPDATE site_active_pointer SET generation_id = $1, catalogue_sequence = $2, payload_sha256 = $3, activated_at = $4 WHERE singleton = 1",
    [g.rows[0].id, doc.catalogue_sequence, doc.payload_sha256, NOW]);
  generation.resetGenerationCache();
}

let pool;
before(async () => { await resetDb(); pool = newPool(); });
after(async () => { await pool.end(); await poolModule.getPool().end(); });

test("génération 480 familles (forme de la 76 + 1 famille fautive) : 479 servies, la fautive mise de côté, prix refusé sur son article, une ligne de journal sans données", async () => {
  const doc = makeDoc(480, 76, (d) => {
    d.media_refs.find((m) => m.sha256 === sha("origine-77")).size = 26 * MO;           // la photo d'origine de l'incident : plus jugée (L1)
    d.families[199].items[0].public_sell_price_windows[0].tax_basis_or_status = "TTC";  // la fautive (L2)
  });
  await activate(pool, doc);
  const active = await generation.getActiveGeneration();
  assert.equal(active.status, "ACTIVE", "intègre : la lecture BC2 ne juge pas la forme");

  const warnings = [];
  const warn = console.warn;
  console.warn = (line) => warnings.push(String(line));
  let gen;
  try {
    const src = new source.ActiveGenerationSource();
    gen = await src.getGeneration();
    await src.getGeneration();
    assert.equal(await src.getMedia(sha("derive-200")), null, "média de la famille écartée : plus servi");
  } finally {
    console.warn = warn;
  }
  assert.equal(gen.status, "ACTIVE");
  assert.equal(gen.catalogue_sequence, 76);
  assert.equal(gen.snapshot.families.length, 479);
  assert.equal(gen.snapshot.families.some((f) => f.public_family_key === familyKey(200)), false);
  assert.equal(gen.snapshot.families.some((f) => f.public_family_key === familyKey(77)), true, "la famille à la photo de 26 Mo est servie");
  assert.equal(Object.isFrozen(gen.snapshot), true);
  assert.deepEqual(source.setAsideOfActive(), {
    catalogue_sequence: 76,
    set_aside: [{ family_key: familyKey(200), public_item_keys: [itemKey(200)], rule: "window.tax_basis_or_status" }],
  });
  assert.equal(warnings.length, 1, "une ligne par génération");
  assert.match(warnings[0], /génération 76 : 1 famille\(s\) mise\(s\) de côté \(window\.tax_basis_or_status×1\)/);
  assert.equal(warnings[0].includes(familyKey(200)) || warnings[0].includes(itemKey(200)), false, "aucune donnée au journal");

  // Prix (affichage) sur le document servi, et chemin transactionnel (asV1 du document actif brut) : même refus, jamais un prix.
  for (const snapshot of [gen.snapshot, active.snapshot]) {
    const refused = served.selectPriceOnServed({ snapshot, status: "ACTIVE" }, itemKey(200), {}, 1, NOW);
    assert.equal(refused.selection, null);
    assert.deepEqual(refused.error_codes, ["ITEM_NOT_PUBLISHED"]);
    assert.equal(served.selectPriceOnServed({ snapshot, status: "ACTIVE" }, itemKey(77), {}, 1, NOW).selection?.public_item_key, itemKey(77));
  }
});

test("génération suivante illisible dans son ensemble (enveloppe) : catalogue indisponible, l'ancienne n'est jamais servie", async () => {
  await activate(pool, makeDoc(3, 77, (d) => { d.scope = "autre"; }));
  const src = new source.ActiveGenerationSource();
  await assert.rejects(src.getGeneration(), (error) => error.reason === "GENERATION_REFUSED" && /refusée \(envelope\.scope\)/.test(error.message));
  await assert.rejects(src.getMedia(sha("derive-1")), (error) => error.reason === "GENERATION_REFUSED");
});

test("génération dont toutes les familles sont fautives : catalogue indisponible", async () => {
  await activate(pool, makeDoc(3, 78, (d) => { for (const f of d.families) f.name = ""; }));
  await assert.rejects(new source.ActiveGenerationSource().getGeneration(), (error) => error.reason === "GENERATION_REFUSED" && /families\.none_served/.test(error.message));
});
