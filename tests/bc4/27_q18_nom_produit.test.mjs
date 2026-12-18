// Q18-047 de bout en bout, sur PostgreSQL de test, valeurs inventées : le devis et la commande figent le nom du produit dans les lignes du
// reçu (`item_label`) ; la confirmation (réponse de l'envoi), le reçu relu plus tard et l'accusé en mode fichier montrent ce nom ;
// un renommage du produit dans une génération suivante ne change pas un reçu déjà délivré (jamais recalculé depuis le catalogue courant).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, activate, businessCase, enc, newPool, resetDb, siteDb } from "./helpers.mjs";

const requireBuild = createRequire(import.meta.url);
const build = (rel) => requireBuild(join(ROOT, ".bc4-build", rel));
const requests = build("lib/site-requests/submit.js");
const receipt = build("lib/site-transactions/receipt.js");
const ack = build("lib/site-ack-mail/ack.js");
const commerce = build("lib/site-commerce/document.js");
const { canonicalBytes } = build("c0/ts/src/jsonc.js");
const snapshot = build("c0/ts/src/snapshot.js");
const { displayName } = build("lib/site-catalog/display-name.js");

const NOW = "2026-10-20T09:00:00Z";
const ENV = ["SITE_ACK_MAIL_MODE", "SITE_ACK_MAIL_DIR", "SITE_ACK_PDF_WAIT_MINUTES"];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
let pool, dir, doc;

const json = (r) => JSON.parse(Buffer.from(r.body).toString("utf8"));
const orderRequest = (key) => ({ ...JSON.parse(Buffer.from(businessCase("F_QUOTE_ORDER.order_valid").bytes).toString("utf8")), idempotency_key: key });
const quoteRequest = (key) => ({ ...JSON.parse(Buffer.from(businessCase("F_QUOTE_ORDER.quote_priced").bytes).toString("utf8")), idempotency_key: key });
const address = { name: "Mairie de Val-Fictif", line1: "7 allée Fictive", line2: "", postal_code: "00000", city: "Val-Fictif" };
const orderExtras = { commerce_sequence: 1, privacy_notice: "m1", total_ttc: "150.90", addresses: { delivery: address, billing: null }, customer_refs: { siret: "", order_number: "ENG-0001", service_code: "SVC-A" }, payment_method: "mandat_administratif", terms: { accepted: true, cgv_version: "c1" } };

/** Le nom attendu d'une ligne : celui de sa famille dans la génération servie à l'envoi. */
function familyNameOf(key) {
  const family = doc.families.find((f) => f.items.some((i) => i.public_item_key === key));
  return displayName(family.name);
}

before(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), "prodes-q18-047-"));
  Object.assign(process.env, { SITE_ACK_MAIL_MODE: "fichier", SITE_ACK_MAIL_DIR: dir, SITE_ACK_PDF_WAIT_MINUTES: "0" });
  await resetDb();
  pool = newPool();
  await activate(pool, "F_SELL_WINDOWS.activate");
  doc = structuredClone((await siteDb.getActiveGeneration(pool)).snapshot);
  const d = {
    contract_version: "site_commerce.v1", publication_id: "pub-0001", commerce_sequence: 1, generated_at_utc: "2026-10-20T08:00:00Z", tax_rate: "20.00",
    delivery_rendez_vous: { label: "Livraison sur rendez-vous", amount_ht: "20.00" },
    payment: { cheque: { label: "Chèque", instructions: "Texte d'attente chèque." }, virement: { label: "Virement", instructions: "Texte d'attente virement." }, mandat_administratif: { label: "Mandat administratif", instructions: "Texte d'attente mandat." } },
    privacy_notice: { version: "m1", text: "Texte d'attente." }, cgv_version: "c1",
    acknowledgement: { quote: { subject: "S", body: "{numero}\n{recapitulatif}" }, order: { subject: "S", body: "{numero}\n{recapitulatif}" }, message: { subject: "S", body: "{numero}" } },
    sender: { name: "Boutique Exemple", address: "site@exemple.invalid" },
  };
  d.payload_sha256 = commerce.documentDigest(d);
  await pool.query("INSERT INTO site_commerce_active (singleton, commerce_sequence, publication_id, payload_sha256, document_bytes, ack_bytes) VALUES (1, $1, $2, $3, $4, $5)",
    [1, d.publication_id, d.payload_sha256, Buffer.from(canonicalBytes(d)), Buffer.from("{}")]);
});
after(async () => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await pool?.end();
  if (dir) await fs.rm(dir, { recursive: true, force: true });
});

async function eml(number) {
  await ack.drainFileAcknowledgements(pool);
  const file = (await fs.readdir(dir)).find((name) => name.startsWith(number) && name.endsWith(".eml"));
  assert.ok(file, `accusé ${number} écrit`);
  const raw = await fs.readFile(join(dir, file), "utf8");
  const boundary = /boundary="([^"]+)"/.exec(raw)?.[1];
  const body = boundary ? raw.split(`--${boundary}`)[1].split("\r\n\r\n")[1] : raw.split("\r\n\r\n").slice(1).join("\r\n\r\n");
  return Buffer.from(body.replace(/\s/g, ""), "base64").toString("utf8");
}

for (const [kind, request, extras] of [["order", orderRequest, orderExtras], ["quote_request", quoteRequest, { commerce_sequence: 1, privacy_notice: "m1" }]]) {
  test(`${kind} : la confirmation, le reçu relu et l'accusé en mode fichier portent le nom du produit ; un renommage ultérieur ne le change pas`, async () => {
    doc = structuredClone((await siteDb.getActiveGeneration(pool)).snapshot);   // la génération servie à l'envoi (le test précédent a pu la changer)
    const body = request(`${kind}:q18:047`);
    body.catalogue_sequence = doc.catalogue_sequence;
    const sent = await requests.submitRequest({ pool, now: () => NOW }, kind, enc({ request: body, extras }));
    assert.equal(sent.status, 200, Buffer.from(sent.body).toString("utf8").slice(0, 300));
    const out = json(sent);
    const lines = out.receipt.lines;
    assert.ok(lines.length > 0);
    for (const l of lines) assert.ok(l.item_label.startsWith(familyNameOf(l.public_item_key)), `${l.public_item_key} : « ${l.item_label} »`);
    assert.ok(lines.every((l) => l.item_label !== "Modèle unique"));

    const mail = await eml(out.number);
    for (const l of lines) assert.ok(mail.includes(l.item_label), `accusé : ${l.item_label}`);

    // Le produit est renommé dans une génération suivante : le reçu déjà délivré ne bouge pas.
    const renamed = structuredClone(doc);
    renamed.catalogue_sequence = doc.catalogue_sequence + 100;
    renamed.publication_id = `pub-renomme-${renamed.catalogue_sequence}`;
    renamed.coverage.previous_catalogue_sequence = null;
    renamed.coverage.previous_payload_sha256 = null;
    for (const f of renamed.families) f.name = `Nom changé ${kind} ${f.public_family_key}`;
    renamed.payload_sha256 = snapshot.payloadSha256(renamed);
    const bytes = Buffer.from(canonicalBytes(renamed));
    await pool.query("UPDATE site_generation SET status = 'SUPERSEDED' WHERE status = 'ACTIVE'");
    const g = await pool.query(
      `INSERT INTO site_generation (publication_id, projection_id, scope_key, catalogue_sequence, payload_sha256, snapshot_bytes, snapshot_json, transport_json, status, last_result,
         staged_at, verified_at, activated_at, ack_json, ack_bytes)
       VALUES ($1, $2, $3, $4, $5, $6, convert_from($6, 'UTF8')::jsonb, '{}'::jsonb, 'ACTIVE', '{}'::jsonb, $7, $7, $7, '{}'::jsonb, $8) RETURNING id`,
      [renamed.publication_id, renamed.projection_id, renamed.scope_key, renamed.catalogue_sequence, renamed.payload_sha256, bytes, NOW, Buffer.from("{}")]);
    await pool.query("UPDATE site_active_pointer SET generation_id = $1, catalogue_sequence = $2, payload_sha256 = $3, activated_at = $4 WHERE singleton = 1",
      [g.rows[0].id, renamed.catalogue_sequence, renamed.payload_sha256, NOW]);
    siteDb.resetGenerationCache();

    const later = await receipt.postReceipt({ pool }, enc({ ref: out.receipt_ref, code: out.access_token }));
    assert.equal(later.status, 200);
    const relu = json(later).receipt.lines;
    assert.deepEqual(relu.map((l) => l.item_label), lines.map((l) => l.item_label), "le reçu relu garde le nom figé");
    assert.ok(relu.every((l) => !l.item_label.startsWith(`Nom changé ${kind}`)));
  });
}
