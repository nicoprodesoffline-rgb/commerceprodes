// Cercle C, PR 4 : une commande envoyée par le vrai parcours garde sa copie des adresses quand le carnet du compte change.
// Génération F_SELL_WINDOWS.activate, corps C0 F_QUOTE_ORDER ; compte, adresses et organisme inventés, sous example.invalid.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ROOT, activate, businessCase, enc, newPool, resetDb } from "./helpers.mjs";

const requireBuild = createRequire(import.meta.url);
const build = (rel) => requireBuild(join(ROOT, ".bc4-build", rel));
const requests = build("lib/site-requests/submit.js");
const commerce = build("lib/site-commerce/document.js");
const { canonicalBytes } = build("c0/ts/src/jsonc.js");
const book = requireBuild(join(ROOT, ".accounts-build/lib/site-accounts/book.js"));

let pool;
const NOW = "2026-10-20T09:00:00Z";
before(async () => { await resetDb(); pool = newPool(); await activate(pool, "F_SELL_WINDOWS.activate"); });
after(async () => { await pool.end(); });

const settings = (over = {}) => {
  const d = {
    contract_version: "site_commerce.v1", publication_id: "pub-0001", commerce_sequence: 1, generated_at_utc: "2026-10-20T08:00:00Z", tax_rate: "20.00",
    delivery_rendez_vous: { label: "Livraison sur rendez-vous", amount_ht: "20.00" },
    payment: { cheque: { label: "Chèque", instructions: "Texte d'attente chèque." }, virement: { label: "Virement", instructions: "Texte d'attente virement." }, mandat_administratif: { label: "Mandat administratif", instructions: "Texte d'attente mandat." } },
    privacy_notice: { version: "m1", text: "Texte d'attente." }, cgv_version: "c1",
    acknowledgement: { quote: { subject: "S", body: "{numero}" }, order: { subject: "S", body: "{numero}" }, message: { subject: "S", body: "{numero}" } }, sender: null, ...over,
  };
  return { ...d, payload_sha256: commerce.documentDigest(d) };
};
async function install(doc) {
  const bytes = canonicalBytes(doc);
  await pool.query("DELETE FROM site_commerce_active");
  await pool.query("INSERT INTO site_commerce_active (singleton, commerce_sequence, publication_id, payload_sha256, document_bytes, ack_bytes) VALUES (1, $1, $2, $3, $4, $5)", [doc.commerce_sequence, doc.publication_id, doc.payload_sha256, Buffer.from(bytes), Buffer.from("{}")]);
}

const orderRequest = (key) => ({ ...JSON.parse(Buffer.from(businessCase("F_QUOTE_ORDER.order_valid").bytes).toString("utf8")), idempotency_key: key });
const quoteRequest = (key) => ({ ...JSON.parse(Buffer.from(businessCase("F_QUOTE_ORDER.quote_priced").bytes).toString("utf8")), idempotency_key: key });
const address = { name: "Mairie de Val-Fictif", line1: "7 allée Fictive", line2: "", postal_code: "00000", city: "Val-Fictif" };
const orderExtras = (over = {}) => ({ commerce_sequence: 1, privacy_notice: "m1", total_ttc: "150.90", addresses: { delivery: address, billing: null }, customer_refs: { siret: "", order_number: "ENG-0001", service_code: "SVC-A" }, payment_method: "mandat_administratif", terms: { accepted: true, cgv_version: "c1" }, ...over });
async function send(kind, body) {
  const r = await requests.submitRequest({ pool, now: () => NOW }, kind, enc(body));
  return { status: r.status, body: JSON.parse(Buffer.from(r.body).toString("utf8")) };
}
const stored = async (ref) => (await pool.query("SELECT addresses FROM site_order WHERE order_ref = $1", [ref])).rows[0].addresses;

test("carnet du compte : modifier puis retirer l'adresse choisie ne réécrit pas la commande envoyée", async () => {
  await install(settings());
  await pool.query(`INSERT INTO site_account_user (id, name, email, "emailVerified", phone, "customerType") VALUES ('compte-essai-1', 'Personne fictive', 'carnet-bc4@example.invalid', true, '0100000000', 'collectivite')`);
  const added = await book.addAddress(pool, "compte-essai-1", { kind: "delivery", ...address });
  const billing = await book.addAddress(pool, "compte-essai-1", { kind: "billing", ...address, name: "Service comptable fictif" });
  assert.ok(added.id && billing.id);
  // Ce que fait le formulaire préremplis : il recopie les adresses du carnet dans la demande.
  const sent = await send("order", { request: orderRequest("order:carnet:0001"), extras: orderExtras({ addresses: { delivery: address, billing: { ...address, name: "Service comptable fictif" } } }) });
  assert.equal(sent.status, 200, JSON.stringify(sent.body).slice(0, 300));
  const original = await stored(sent.body.receipt_ref);
  assert.equal(original.delivery.city, "Val-Fictif"); assert.equal(original.billing.name, "Service comptable fictif");

  assert.equal(await book.updateAddress(pool, "compte-essai-1", added.id, { ...address, city: "Ville-Changée" }), "ok");
  assert.deepEqual(await stored(sent.body.receipt_ref), original, "après modification du carnet : la commande garde l'adresse d'origine");
  const replaced = await book.addAddress(pool, "compte-essai-1", { kind: "billing", ...address, name: "Autre service fictif" });
  assert.ok(replaced.id);
  assert.deepEqual(await stored(sent.body.receipt_ref), original, "après remplacement de la facturation : inchangée");
  assert.equal(await book.removeAddress(pool, "compte-essai-1", added.id), "ok");
  assert.deepEqual(await stored(sent.body.receipt_ref), original, "après retrait du carnet : inchangée");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM site_account_address WHERE user_id = 'compte-essai-1' AND kind = 'delivery'")).rows[0].n, 0);
});
