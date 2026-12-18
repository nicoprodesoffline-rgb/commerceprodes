// Q18-035/040 (décision Owner) : plus de garde-fou visible « prix vérifiés ». Si un prix a changé entre le panier et l'envoi, la demande est
// acceptée et le total retenu est TOUJOURS celui du serveur, sur la génération servie ; aucun montant du navigateur n'est retenu.
// Restent refusés, sans prix : article absent, écarté ou sans fenêtre de prix. Restent : case CGV (terms_required) et version enregistrée.
// Rejeu de la même clé après un changement de prix : même reçu. Journal : « prix réécrit », compte et séquences, aucun montant.
// PostgreSQL de test, valeurs inventées (F_SELL_WINDOWS, F_QUOTE_ORDER).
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
const identity = build("c0/ts/src/identity.js");

const NOW = "2026-10-20T09:00:00Z";
const CHJ = "PI-000000CHJ";
let pool, base;

const orderRequest = (key) => ({ ...JSON.parse(Buffer.from(businessCase("F_QUOTE_ORDER.order_valid").bytes).toString("utf8")), idempotency_key: key });
const quoteRequest = (key) => ({ ...JSON.parse(Buffer.from(businessCase("F_QUOTE_ORDER.quote_priced").bytes).toString("utf8")), idempotency_key: key });
const address = { name: "Mairie de Val-Fictif", line1: "7 allée Fictive", line2: "", postal_code: "00000", city: "Val-Fictif" };
const orderExtras = (over = {}) => ({ commerce_sequence: 1, privacy_notice: "m1", total_ttc: "150.90", addresses: { delivery: address, billing: null }, customer_refs: { siret: "", order_number: "ENG-0001", service_code: "SVC-A" }, payment_method: "mandat_administratif", terms: { accepted: true, cgv_version: "c1" }, ...over });

async function send(kind, request, extras) {
  const r = await requests.submitRequest({ pool, now: () => NOW }, kind, enc({ request, extras }));
  return { status: r.status, body: JSON.parse(Buffer.from(r.body).toString("utf8")) };
}

/** Nouvelle génération ACTIVE : le prix de la fenêtre R-401-T10 (article CHJ) passe à `unit`. */
async function reprice(sequence, unit) {
  const doc = structuredClone(base);
  doc.catalogue_sequence = sequence;
  doc.publication_id = `pub-prix-${sequence}`;
  doc.coverage.previous_catalogue_sequence = null;
  doc.coverage.previous_payload_sha256 = null;
  for (const f of doc.families) for (const i of f.items) for (const w of i.public_sell_price_windows) if (w.rate_id === "R-401-T10") w.unit_amount = unit;
  doc.payload_sha256 = snapshot.payloadSha256(doc);
  await pool.query("UPDATE site_generation SET status = 'SUPERSEDED' WHERE status = 'ACTIVE'");
  const g = await pool.query(
    `INSERT INTO site_generation (publication_id, projection_id, scope_key, catalogue_sequence, payload_sha256, snapshot_bytes, snapshot_json, transport_json, status, last_result,
       staged_at, verified_at, activated_at, ack_json, ack_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, convert_from($6, 'UTF8')::jsonb, '{}'::jsonb, 'ACTIVE', '{}'::jsonb, $7, $7, $7, '{}'::jsonb, $8) RETURNING id`,
    [doc.publication_id, doc.projection_id, doc.scope_key, sequence, doc.payload_sha256, Buffer.from(canonicalBytes(doc)), NOW, Buffer.from("{}")]);
  await pool.query("UPDATE site_active_pointer SET generation_id = $1, catalogue_sequence = $2, payload_sha256 = $3, activated_at = $4 WHERE singleton = 1",
    [g.rows[0].id, sequence, doc.payload_sha256, NOW]);
  siteDb.resetGenerationCache();
}
const lineOf = (body, key) => body.receipt.lines.find((l) => l.public_item_key === key);
const count = async (sql) => (await pool.query(sql)).rows[0].n;

before(async () => {
  await resetDb();
  pool = newPool();
  await activate(pool, "F_SELL_WINDOWS.activate");
  base = structuredClone((await siteDb.getActiveGeneration(pool)).snapshot);
  const d = {
    contract_version: "site_commerce.v1", publication_id: "pub-0001", commerce_sequence: 1, generated_at_utc: "2026-10-20T08:00:00Z", tax_rate: "20.00",
    delivery_rendez_vous: { label: "Livraison sur rendez-vous", amount_ht: "20.00" },
    payment: { cheque: { label: "Chèque", instructions: "Texte d'attente chèque." }, virement: { label: "Virement", instructions: "Texte d'attente virement." }, mandat_administratif: { label: "Mandat administratif", instructions: "Texte d'attente mandat." } },
    privacy_notice: { version: "m1", text: "Texte d'attente." }, cgv_version: "c1",
    acknowledgement: { quote: { subject: "S", body: "{numero}" }, order: { subject: "S", body: "{numero}" }, message: { subject: "S", body: "{numero}" } }, sender: null,
  };
  d.payload_sha256 = commerce.documentDigest(d);
  await pool.query("INSERT INTO site_commerce_active (singleton, commerce_sequence, publication_id, payload_sha256, document_bytes, ack_bytes) VALUES (1, $1, $2, $3, $4, $5)",
    [1, d.publication_id, d.payload_sha256, Buffer.from(canonicalBytes(d)), Buffer.from("{}")]);
  await reprice(8, "12.00");                                              // le panier (séquence 7, 11,00) est périmé
});
after(async () => { await pool.end(); });

let first;
test("commande sur un panier périmé (séquence 7, 11,00) : acceptée, lignes et total du serveur (séquence 8, 12,00), TTC du navigateur ignoré, CGV enregistrées", async () => {
  first = await send("order", orderRequest("order:q18:035-a"), orderExtras());
  assert.equal(first.status, 200, JSON.stringify(first.body).slice(0, 300));
  assert.equal(first.body.receipt.catalogue_sequence, 8);
  assert.deepEqual([lineOf(first.body, CHJ).unit_amount, lineOf(first.body, CHJ).line_total], ["12.00", "120.00"]);
  assert.equal(first.body.receipt.total_amount, "135.75");
  assert.deepEqual([first.body.amounts.total_ht, first.body.amounts.total_tva, first.body.amounts.total_ttc], ["135.75", "27.15", "162.90"], "jamais 150,90 (TTC envoyé)");
  const row = (await pool.query("SELECT terms, amounts FROM site_order WHERE number = $1", [first.body.number])).rows[0];
  assert.equal(row.terms.cgv_version, "c1");
  assert.equal(row.terms.accepted, true);
  assert.equal(row.amounts.total_ttc, "162.90");
  const log = (await pool.query("SELECT detail FROM site_transaction_log WHERE object_ref = $1 AND outcome = 'RECEIVED'", [first.body.receipt_ref])).rows[0];
  assert.deepEqual(log.detail, { repriced: { lines: 1, request_sequence: 7, served_sequence: 8 } }, "compte et séquences, aucun montant");
});

test("montants falsifiés par le navigateur sur la génération servie : ignorés, montants du serveur", async () => {
  const request = orderRequest("order:q18:035-b");
  request.catalogue_sequence = 8;
  for (const l of request.lines) { l.unit_amount = "0.01"; l.line_total = (0.01 * l.quantity).toFixed(2); }
  request.total_amount = "0.13";
  const r = await send("order", request, orderExtras({ total_ttc: "1.00" }));
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  assert.equal(lineOf(r.body, CHJ).unit_amount, "12.00");
  assert.equal(r.body.amounts.total_ttc, "162.90");
});

test("rejeu de la même clé après un nouveau changement de prix : le même reçu, rien de réécrit", async () => {
  await reprice(9, "13.00");
  const replay = await send("order", orderRequest("order:q18:035-a"), orderExtras());
  assert.equal(replay.status, 200, JSON.stringify(replay.body).slice(0, 300));
  assert.equal(replay.body.outcome, "REPLAY_SAME_RECEIPT");
  assert.equal(replay.body.number, first.body.number);
  assert.equal(lineOf(replay.body, CHJ).unit_amount, "12.00", "le reçu d'origine");
  assert.equal(await count("SELECT count(*)::int AS n FROM site_order WHERE idempotency_key = 'order:q18:035-a'"), 1);
});

test("article absent de la génération servie : toujours refusé, sans prix ni écriture", async () => {
  const request = orderRequest("order:q18:035-c");
  request.lines[1].public_item_key = identity.makeKey("item", 900001);
  const before = await count("SELECT count(*)::int AS n FROM site_order");
  const r = await send("order", request, orderExtras());
  assert.equal(r.status, 404, JSON.stringify(r.body).slice(0, 300));
  assert.deepEqual(r.body.error_codes, ["ITEM_NOT_PUBLISHED"], "refusé pour sa raison, jamais « prix changé »");
  assert.equal(r.body.receipt, undefined);
  assert.equal(await count("SELECT count(*)::int AS n FROM site_order"), before);
});

test("case CGV non cochée : toujours refusée (terms_required), même avec des prix à réécrire", async () => {
  const r = await send("order", orderRequest("order:q18:035-d"), orderExtras({ terms: { accepted: false, cgv_version: "c1" } }));
  assert.equal(r.status, 422);
  assert.deepEqual(r.body.detail.rules, ["terms_required"]);
});

test("devis chiffré sur un panier périmé : accepté, prix du serveur, jamais CATALOG_CHANGED", async () => {
  const r = await send("quote_request", quoteRequest("quote:q18:035-e"), { commerce_sequence: 1, privacy_notice: "m1", total_ttc: "1.00" });
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  assert.equal(r.body.receipt.catalogue_sequence, 9);
  assert.equal(lineOf(r.body, CHJ).unit_amount, "13.00");
  const replay = await send("quote_request", quoteRequest("quote:q18:035-e"), { commerce_sequence: 1, privacy_notice: "m1", total_ttc: "2.00" });
  assert.equal(replay.body.outcome, "REPLAY_SAME_RECEIPT", "le TTC du navigateur n'entre pas dans l'identité de la demande");
  assert.equal(replay.body.number, r.body.number);
});
