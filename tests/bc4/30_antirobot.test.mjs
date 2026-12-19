// Q18-033 / Q18-049 : anti-robot du devis et du contact, vérifié au serveur, ÉTEINT sans clés. Réponses simulées, aucune clé, aucun appel réseau ; valeurs inventées.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ROOT, activate, enc, newPool, resetDb, siteRequest } from "./helpers.mjs";

const requireBuild = createRequire(import.meta.url);
const build = (rel) => requireBuild(join(ROOT, ".bc4-build", rel));
const requests = build("lib/site-requests/submit.js");
const commerce = build("lib/site-commerce/document.js");
const { canonicalBytes } = build("c0/ts/src/jsonc.js");

const NOW = "2026-10-20T09:00:00Z";
let pool;
const quoteRequest = (key) => ({ ...siteRequest("F_QUOTE_ORDER.quote_priced"), idempotency_key: key });
const orderRequest = (key) => ({ ...siteRequest("F_QUOTE_ORDER.order_valid"), idempotency_key: key });
const address = { name: "Mairie de Val-Fictif", line1: "7 allée Fictive", line2: "", postal_code: "00000", city: "Val-Fictif" };
const quoteExtras = (over = {}) => ({ commerce_sequence: 1, privacy_notice: "m1", ...over });
const message = (key, over = {}) => ({ extras: { idempotency_key: key, commerce_sequence: 1, privacy_notice: "m1", contact: { organisation: "", name: "Camille Exemple", email: "camille@val-fictif.example", phone: "04 00 00 00 00" }, message: "Une question d'essai.", product: null, ...over } });
const calls = [];
const challenge = async (token, action) => { calls.push([token, action]); return token === "jeton-valable"; };
async function send(kind, body, deps = {}) {
  const r = await requests.submitRequest({ pool, now: () => NOW, challenge, ...deps }, kind, enc(body));
  return { status: r.status, body: JSON.parse(Buffer.from(r.body).toString("utf8")) };
}
const state = async () => Object.fromEntries(await Promise.all(["site_quote_request", "site_message", "site_order", "site_outbox_event"].map(async (t) => [t, (await pool.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n])));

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

test("jeton refusé ou absent → 403 CHALLENGE_REFUSED pour le devis et le contact, rien d'écrit ; action distincte par formulaire", async () => {
  const before = await state();
  calls.length = 0;
  for (const token of [undefined, "jeton-d-un-autre"]) {
    const extra = token === undefined ? {} : { turnstile_token: token };
    for (const r of [await send("quote_request", { request: quoteRequest("quote:robot:0001"), extras: quoteExtras(extra) }), await send("message", message("message:robot:0001", extra))]) {
      assert.equal(r.status, 403, JSON.stringify(r.body).slice(0, 200));
      assert.deepEqual(r.body.error_codes, ["CHALLENGE_REFUSED"]);
    }
  }
  assert.deepEqual(calls, [["", "quote"], ["", "contact"], ["jeton-d-un-autre", "quote"], ["jeton-d-un-autre", "contact"]]);
  assert.deepEqual(await state(), before);
});

test("jeton valable → reçu ; même envoi rejoué avec un jeton usé → même reçu sans nouveau contrôle ni nouvelle ligne", async () => {
  for (const [kind, body] of [["quote_request", (t) => ({ request: quoteRequest("quote:robot:0002"), extras: quoteExtras({ turnstile_token: t }) })], ["message", (t) => message("message:robot:0002", { turnstile_token: t })]]) {
    const first = await send(kind, body("jeton-valable"));
    assert.equal(first.status, 200, JSON.stringify(first.body).slice(0, 300));
    const after = await state();
    calls.length = 0;
    const again = await send(kind, body("jeton-neuf-ou-usé"));
    assert.equal(again.body.outcome, "REPLAY_SAME_RECEIPT", JSON.stringify(again.body).slice(0, 200));
    assert.equal(again.body.number, first.body.number);
    assert.deepEqual([calls, await state()], [[], after]);
  }
});

test("la commande n'est pas concernée ; champ piège traité avant le contrôle ; sans clés ni contrôle simulé, rien ne change", async () => {
  calls.length = 0;
  const order = await send("order", { request: orderRequest("order:robot:0001"), extras: quoteExtras({ addresses: { delivery: address, billing: null }, customer_refs: { siret: "", order_number: "", service_code: "" }, payment_method: "virement", terms: { accepted: true, cgv_version: "c1" } }) });
  assert.equal(order.status, 200, JSON.stringify(order.body).slice(0, 300));
  const trap = await send("message", message("message:robot:0003", { website: "x" }));
  assert.equal(trap.status, 200);
  assert.deepEqual(calls, []);
  assert.equal(process.env.SITE_TURNSTILE_SECRET_KEY, undefined);
  const off = await send("message", message("message:robot:0004"), { challenge: undefined });
  assert.equal(off.status, 200, JSON.stringify(off.body).slice(0, 200));
});
