// Décision Owner (#130) : « SIRET obligatoire, TVA facultative » pour une collectivité. extras.customer_type ∈ {particulier, entreprise, association,
// collectivite} est lu et contrôlé par le serveur, NON enregistré (avenant à venir) et hors de l'empreinte des extras ; absent = comportement d'avant.
// Collectivité + SIRET vide → 422 siret_required, sans écriture ni numéro ; siret_format inchangé ; /devis non concerné. PostgreSQL de test, valeurs inventées.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ROOT, activate, businessCase, enc, newPool, resetDb, siteRequest } from "./helpers.mjs";

const requireBuild = createRequire(import.meta.url);
const build = (rel) => requireBuild(join(ROOT, ".bc4-build", rel));
const requests = build("lib/site-requests/submit.js");
const commerce = build("lib/site-commerce/document.js");
const { canonicalBytes } = build("c0/ts/src/jsonc.js");

const NOW = "2026-10-20T09:00:00Z";
let pool;
const orderRequest = (key) => ({ ...siteRequest("F_QUOTE_ORDER.order_valid"), idempotency_key: key });
const quoteRequest = (key) => ({ ...siteRequest("F_QUOTE_ORDER.quote_priced"), idempotency_key: key });
const address = { name: "Mairie de Val-Fictif", line1: "7 allée Fictive", line2: "", postal_code: "00000", city: "Val-Fictif" };
const extras = (over = {}) => ({ commerce_sequence: 1, privacy_notice: "m1", addresses: { delivery: address, billing: null }, customer_refs: { siret: "", order_number: "", service_code: "" }, payment_method: "mandat_administratif", terms: { accepted: true, cgv_version: "c1" }, ...over });
async function send(kind, request, ex) {
  const r = await requests.submitRequest({ pool, now: () => NOW }, kind, enc({ request, extras: ex }));
  return { status: r.status, body: JSON.parse(Buffer.from(r.body).toString("utf8")) };
}
const n = async (sql) => (await pool.query(sql)).rows[0].n;
const counter = async () => (await pool.query("SELECT last FROM site_number_counter WHERE prefix = 'CMD' AND year = 2026")).rows[0]?.last ?? 0;

before(async () => {
  await resetDb();
  pool = newPool();
  await activate(pool, "F_SELL_WINDOWS.activate");
  const d = {
    contract_version: "site_commerce.v1", publication_id: "pub-0001", commerce_sequence: 1, generated_at_utc: "2026-10-20T08:00:00Z", tax_rate: "20.00",
    delivery_rendez_vous: { label: "Livraison sur rendez-vous", amount_ht: "20.00" },
    payment: { cheque: { label: "Chèque", instructions: "x" }, virement: { label: "Virement", instructions: "x" }, mandat_administratif: { label: "Mandat administratif", instructions: "x" } },
    privacy_notice: { version: "m1", text: "Texte d'attente." }, cgv_version: "c1",
    acknowledgement: { quote: { subject: "S", body: "{numero}" }, order: { subject: "S", body: "{numero}" }, message: { subject: "S", body: "{numero}" } }, sender: null,
  };
  d.payload_sha256 = commerce.documentDigest(d);
  await pool.query("INSERT INTO site_commerce_active (singleton, commerce_sequence, publication_id, payload_sha256, document_bytes, ack_bytes) VALUES (1, $1, $2, $3, $4, $5)",
    [1, d.publication_id, d.payload_sha256, Buffer.from(canonicalBytes(d)), Buffer.from("{}")]);
});
after(async () => { await pool.end(); });

test("collectivité sans SIRET → 422 siret_required, rien d'écrit, aucun numéro consommé", async () => {
  const r = await send("order", orderRequest("order:siret:0001"), extras({ customer_type: "collectivite" }));
  assert.equal(r.status, 422, JSON.stringify(r.body).slice(0, 300));
  assert.deepEqual(r.body.detail.rules, ["siret_required"]);
  assert.equal(await n("SELECT count(*)::int AS n FROM site_order"), 0);
  assert.equal(await counter(), 0);
});

test("collectivité avec un SIRET mal formé → siret_format (inchangé), pas siret_required", async () => {
  const r = await send("order", orderRequest("order:siret:0002"), extras({ customer_type: "collectivite", customer_refs: { siret: "1234", order_number: "", service_code: "" } }));
  assert.equal(r.status, 422);
  assert.deepEqual(r.body.detail.rules, ["siret_format"]);
});

test("type inconnu → 422 customer_type, rien d'écrit", async () => {
  const r = await send("order", orderRequest("order:siret:0003"), extras({ customer_type: "mairie" }));
  assert.equal(r.status, 422);
  assert.deepEqual(r.body.detail.rules, ["customer_type"]);
  assert.equal(await n("SELECT count(*)::int AS n FROM site_order"), 0);
});

test("collectivité avec SIRET valide → reçue ; le type n'est ni enregistré ni transmis ; TVA (numéro) toujours facultative", async () => {
  const r = await send("order", orderRequest("order:siret:0004"), extras({ customer_type: "collectivite", customer_refs: { siret: "123 456 789 00012", order_number: "", service_code: "" } }));
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  const row = (await pool.query("SELECT to_jsonb(o) AS o, customer_refs FROM site_order o WHERE number = $1", [r.body.number])).rows[0];
  assert.equal(row.customer_refs.siret, "12345678900012");
  assert.doesNotMatch(JSON.stringify(row.o), /collectivite|customer_type/, "non enregistré");
  const ev = (await pool.query("SELECT event_bytes FROM site_outbox_event WHERE object_ref = $1", [r.body.receipt_ref])).rows[0];
  assert.doesNotMatch(Buffer.from(ev.event_bytes).toString("utf8"), /collectivite|customer_type/, "non transmis à la Factory");
});

test("entreprise, particulier, association ou type absent, SIRET vide → reçues comme avant", async () => {
  for (const [i, type] of [["5", "entreprise"], ["6", "particulier"], ["7", "association"], ["8", undefined]]) {
    const ex = type === undefined ? extras() : extras({ customer_type: type, ...(type === "particulier" ? { payment_method: "virement" } : {}) });   // Q18-039
    const r = await send("order", orderRequest(`order:siret:000${i}`), ex);
    assert.equal(r.status, 200, `${type} : ${JSON.stringify(r.body).slice(0, 200)}`);
  }
});

test("le type n'entre pas dans l'identité de la demande : même clé, autre type → même reçu", async () => {
  const first = await send("order", orderRequest("order:siret:0009"), extras({ customer_type: "entreprise" }));
  const again = await send("order", orderRequest("order:siret:0009"), extras({ customer_type: "association" }));
  assert.equal(again.body.outcome, "REPLAY_SAME_RECEIPT");
  assert.equal(again.body.number, first.body.number);
});

test("/devis : la règle ne s'y applique pas (pas de profil, champ refusé comme avant)", async () => {
  const ok = await send("quote_request", quoteRequest("quote:siret:0001"), { commerce_sequence: 1, privacy_notice: "m1" });
  assert.equal(ok.status, 200, JSON.stringify(ok.body).slice(0, 200));
  const typed = await send("quote_request", quoteRequest("quote:siret:0002"), { commerce_sequence: 1, privacy_notice: "m1", customer_type: "collectivite" });
  assert.equal(typed.status, 422, "clé inconnue des extras d'un devis");
});

test("Q18-039 : particulier + mandat administratif forgé → 422 payment_method, rien d'écrit ; virement accepté ; collectivité garde le mandat", async () => {
  const before = { orders: await n("SELECT count(*)::int AS n FROM site_order"), cmd: await counter() };
  const refused = await send("order", orderRequest("order:reglement:0001"), extras({ customer_type: "particulier", payment_method: "mandat_administratif" }));
  assert.equal(refused.status, 422, JSON.stringify(refused.body).slice(0, 300));
  assert.deepEqual(refused.body.detail.rules, ["payment_method"]);
  assert.deepEqual({ orders: await n("SELECT count(*)::int AS n FROM site_order"), cmd: await counter() }, before);
  const ok = await send("order", orderRequest("order:reglement:0002"), extras({ customer_type: "particulier", payment_method: "virement" }));
  assert.equal(ok.status, 200, JSON.stringify(ok.body).slice(0, 300));
});

const sansOrganisation = (request) => ({ ...request, contact: { ...request.contact, organisation_name: null } });

test("Q18-038 : particulier avec organisation_name null → reçu ; organisation absente en base et dans l'événement ; rejeu = même reçu", async () => {
  const ex = () => extras({ customer_type: "particulier", payment_method: "virement" });
  const r = await send("order", sansOrganisation(orderRequest("order:part:0001")), ex());
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  const row = (await pool.query("SELECT order_ref, contact FROM site_order WHERE number = $1", [r.body.number])).rows[0];
  assert.equal(row.contact.organisation, null);
  assert.equal((await pool.query("SELECT payload FROM site_outbox_event WHERE object_ref = $1", [row.order_ref])).rows[0].payload.contact.organisation, null);
  assert.equal((await send("order", sansOrganisation(orderRequest("order:part:0001")), ex())).body.number, r.body.number);
});

test("Q18-038 : commande d'un autre type (ou sans type) et devis avec organisation_name null → toujours refusés, rien d'écrit", async () => {
  const state = async () => ({ orders: await n("SELECT count(*)::int AS n FROM site_order"), quotes: await n("SELECT count(*)::int AS n FROM site_quote_request"), cmd: await counter() });
  const before = await state();
  for (const [i, type] of [["1", "entreprise"], ["2", "association"], ["3", "collectivite"], ["4", undefined]]) {
    const ex = type === undefined ? extras() : extras({ customer_type: type, customer_refs: { siret: "0".repeat(14), order_number: "", service_code: "" } });
    const r = await send("order", sansOrganisation(orderRequest(`order:org:000${i}`)), ex);
    assert.equal(r.status, 422, `${type} : ${JSON.stringify(r.body).slice(0, 200)}`);
    assert.deepEqual(r.body.detail.rules, ["organisation_required"], String(type));
  }
  const quote = await send("quote_request", sansOrganisation(quoteRequest("quote:org:0001")), { commerce_sequence: 1, privacy_notice: "m1" });
  assert.equal(quote.status, 422, JSON.stringify(quote.body).slice(0, 200));
  assert.deepEqual(await state(), before);
});

test("Q18-045 : collectivité avec chèque ou virement → 422 payment_method, rien d'écrit, aucun numéro consommé ; avec le mandat → reçue", async () => {
  const before = await counter();
  const orders = await n("SELECT count(*)::int AS n FROM site_order");
  for (const [i, method] of [["1", "cheque"], ["2", "virement"]]) {
    const r = await send("order", orderRequest(`order:q18045:000${i}`), extras({ customer_type: "collectivite", payment_method: method, customer_refs: { siret: "123 456 789 00012", order_number: "", service_code: "" } }));
    assert.equal(r.status, 422, `${method} : ${JSON.stringify(r.body).slice(0, 300)}`);
    assert.deepEqual(r.body.detail.rules, ["payment_method"], method);
  }
  assert.equal(await n("SELECT count(*)::int AS n FROM site_order"), orders);
  assert.equal(await counter(), before);
  const ok = await send("order", orderRequest("order:q18045:0003"), extras({ customer_type: "collectivite", customer_refs: { siret: "123 456 789 00012", order_number: "", service_code: "" } }));
  assert.equal(ok.status, 200, JSON.stringify(ok.body).slice(0, 300));
  const row = (await pool.query("SELECT payment FROM site_order WHERE number = $1", [ok.body.number])).rows[0];
  assert.equal(row.payment.method, "mandat_administratif");
});
