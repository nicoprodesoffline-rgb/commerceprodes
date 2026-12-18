// Lecture tolérante (revue QA de 4685d187, P2) : le devis et la commande lisent le document SERVI, familles mises de côté retirées,
// pour les libellés et les lots comme pour les prix. Sondes S1 (article null dans une famille écartée) et S2 (clé d'article en double
// portée par une famille écartée, avec un lot) ; documents inventés, sur PostgreSQL de test.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ROOT, activate, businessCase, enc, newPool, resetDb, siteDb } from "./helpers.mjs";

const requireBuild = createRequire(import.meta.url);
const build = (rel) => requireBuild(join(ROOT, ".bc4-build", rel));
const requests = build("lib/site-requests/submit.js");
const commerce = build("lib/site-commerce/document.js");
const { canonicalBytes } = build("c0/ts/src/jsonc.js");
const snapshot = build("c0/ts/src/snapshot.js");

let pool;
let base;
const NOW = "2026-10-20T09:00:00Z";

const settings = () => {
  const d = {
    contract_version: "site_commerce.v1", publication_id: "pub-0001", commerce_sequence: 1, generated_at_utc: "2026-10-20T08:00:00Z", tax_rate: "20.00",
    delivery_rendez_vous: { label: "Livraison sur rendez-vous", amount_ht: "20.00" },
    payment: { cheque: { label: "Chèque", instructions: "Texte d'attente chèque." }, virement: { label: "Virement", instructions: "Texte d'attente virement." }, mandat_administratif: { label: "Mandat administratif", instructions: "Texte d'attente mandat." } },
    privacy_notice: { version: "m1", text: "Texte d'attente." }, cgv_version: "c1",
    acknowledgement: { quote: { subject: "S", body: "{numero}" }, order: { subject: "S", body: "{numero}" }, message: { subject: "S", body: "{numero}" } }, sender: null,
  };
  return { ...d, payload_sha256: commerce.documentDigest(d) };
};
const orderRequest = (key) => ({ ...JSON.parse(Buffer.from(businessCase("F_QUOTE_ORDER.order_valid").bytes).toString("utf8")), idempotency_key: key });
const address = { name: "Mairie de Val-Fictif", line1: "7 allée Fictive", line2: "", postal_code: "00000", city: "Val-Fictif" };
const orderExtras = () => ({ commerce_sequence: 1, privacy_notice: "m1", total_ttc: "150.90", addresses: { delivery: address, billing: null }, customer_refs: { siret: "", order_number: "ENG-0001", service_code: "SVC-A" }, payment_method: "mandat_administratif", terms: { accepted: true, cgv_version: "c1" } });

async function order(key, sequence = null) {
  const request = orderRequest(key);
  if (sequence !== null) request.catalogue_sequence = sequence;   // le panier est relu sur la génération active
  const r = await requests.submitRequest({ pool, now: () => NOW }, "order", enc({ request, extras: orderExtras() }));
  const body = JSON.parse(Buffer.from(r.body).toString("utf8"));
  const lines = r.status === 200
    ? (await pool.query("SELECT l.item_label, l.lot FROM site_order_line l JOIN site_order o ON o.id = l.order_id WHERE o.number = $1 ORDER BY l.line_no", [body.number])).rows
    : [];
  return { status: r.status, body, lines };
}

/** Le document actif, plus une famille fautive (mise de côté à la lecture), activé comme le ferait le récepteur ; la ligne précédente passe SUPERSEDED. */
async function activateWithFaulty(sequence, faulty) {
  const doc = structuredClone(base);
  doc.catalogue_sequence = sequence;
  doc.publication_id = `pub-lecture-tolerante-${sequence}`;
  doc.coverage.previous_catalogue_sequence = null;
  doc.coverage.previous_payload_sha256 = null;
  doc.families.push(faulty(structuredClone(base.families[0])));
  doc.payload_sha256 = snapshot.payloadSha256(doc);
  const bytes = Buffer.from(canonicalBytes(doc));
  await pool.query("UPDATE site_generation SET status = 'SUPERSEDED' WHERE status = 'ACTIVE'");
  const g = await pool.query(
    `INSERT INTO site_generation (publication_id, projection_id, scope_key, catalogue_sequence, payload_sha256, snapshot_bytes, snapshot_json,
       transport_json, status, last_result, staged_at, verified_at, activated_at, ack_json, ack_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, convert_from($6, 'UTF8')::jsonb, '{}'::jsonb, 'ACTIVE', '{}'::jsonb, $7, $7, $7, '{}'::jsonb, $8) RETURNING id`,
    [doc.publication_id, doc.projection_id, doc.scope_key, sequence, doc.payload_sha256, bytes, NOW, Buffer.from("{}")],
  );
  await pool.query("UPDATE site_active_pointer SET generation_id = $1, catalogue_sequence = $2, payload_sha256 = $3, activated_at = $4 WHERE singleton = 1",
    [g.rows[0].id, sequence, doc.payload_sha256, NOW]);
  siteDb.resetGenerationCache();
  const active = await siteDb.getActiveGeneration(pool);
  assert.equal(active.status, "ACTIVE", "intègre : servie, la famille fautive sera mise de côté à la lecture");
}

let reference;
before(async () => {
  await resetDb();
  pool = newPool();
  await activate(pool, "F_SELL_WINDOWS.activate");
  base = structuredClone((await siteDb.getActiveGeneration(pool)).snapshot);
  const d = settings();
  await pool.query("INSERT INTO site_commerce_active (singleton, commerce_sequence, publication_id, payload_sha256, document_bytes, ack_bytes) VALUES (1, $1, $2, $3, $4, $5)",
    [d.commerce_sequence, d.publication_id, d.payload_sha256, Buffer.from(canonicalBytes(d)), Buffer.from("{}")]);
  reference = await order("order:lt:0000");
  assert.equal(reference.status, 200, JSON.stringify(reference.body).slice(0, 300));
});
after(async () => { await pool.end(); });

test("S1 : une famille écartée dont un article vaut null ne bloque ni la commande ni ses libellés", async () => {
  await activateWithFaulty(900, (family) => ({ ...family, public_family_key: "PF-00000Z01X", slug: "ecartee-s1", items: [null] }));
  const r = await order("order:lt:0001", 900);
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  assert.deepEqual(r.lines, reference.lines);
});

test("S2 : une famille écartée qui reprend la clé d'un article servi n'écrase ni son libellé ni son lot", async () => {
  const key = orderRequest("x").lines[0].public_item_key;
  await activateWithFaulty(901, (family) => ({
    ...family, public_family_key: "PF-00000Z02X", slug: "ecartee-s2", name: "",
    items: [{ ...family.items[0], public_item_key: key, pack: { paid_units: 10, free_units: 5 } }],   // item.keys : la v1 ne connaît pas `pack`
  }));
  const r = await order("order:lt:0002", 901);
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  assert.deepEqual(r.lines, reference.lines, "libellés et lots de la référence, jamais ceux de la famille écartée");
  assert.ok(r.lines.every((l) => l.lot === null));
});
