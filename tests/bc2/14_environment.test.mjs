// Contrôle receiver data_label (C0 §15, mandat BC2) : staging refuse PRODUCTION, production refuse STAGING_FIXTURE,
// SNAPSHOT_INVALID detail.rules ["envelope.data_label_environment"], appliqué APRÈS shape et AVANT semantic.
// Cas rejoués : F_SIMPLE_READY.activate_first (s1), F_SIMPLE_READY.buy_price_leak (shape),
// F_FULL_CORRUPT.category_unknown (semantic) ; document PRODUCTION dérivé de s1 (octets canoniques recalculés).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { KEYRING, STAGE, activation, body, deps, fullFlow, jsonc, loadCase, newPool, outcomeOf, resetDb, scalar, signing, snapshot } from "./helpers.mjs";

let pool;
before(async () => { await resetDb(); pool = newPool(); });
after(async () => { await pool.end(); });

const PROD_POLICY = { max_withdrawals_without_release: 5, released_expected_withdrawals_digest: null }; // valeur de fixture

test("staging : un snapshot étiqueté PRODUCTION -> SNAPSHOT_INVALID envelope.data_label_environment", async () => {
  const c = loadCase("F_SIMPLE_READY.activate_first");
  const doc = structuredClone(c.doc);
  doc.data_label = "PRODUCTION";
  const res = await STAGE(deps(pool, { now: c.now, policy: c.policy, env: "staging" }), { ...c, bytes: jsonc.canonicalBytes(doc), doc });
  assert.equal(res.status, 422);
  assert.deepEqual(outcomeOf(res), { accepted: false, outcome: "REJECTED", error_codes: ["SNAPSHOT_INVALID"] });
  assert.deepEqual(body(res).detail.rules, ["envelope.data_label_environment"]);
  assert.equal(body(res).stage, "environment");
});

test("production : F_SIMPLE_READY.activate_first (STAGING_FIXTURE) -> SNAPSHOT_INVALID envelope.data_label_environment, rien persisté", async () => {
  const c = loadCase("F_SIMPLE_READY.activate_first");
  const res = await STAGE(deps(pool, { now: c.now, policy: PROD_POLICY, env: "production" }), c);
  assert.deepEqual(body(res).detail.rules, ["envelope.data_label_environment"]);
  assert.equal(await scalar(pool, "SELECT count(*)::int FROM site_generation"), 0);
});

// A6 « repère données d'essai » : le même catalogue inventé, étiqueté PRODUCTION et RE-SIGNÉ avec la clé d'essai. Seule l'étiquette change ;
// il doit passer en production de bout en bout, et le même envoi rester refusé en staging.
test("production : un envoi étiqueté PRODUCTION et signé -> ACTIVATED ; le même envoi en staging -> refusé, rien de plus persisté", async () => {
  const base = loadCase("F_SIMPLE_READY.activate_first");
  const doc = structuredClone(base.doc);
  doc.data_label = "PRODUCTION";
  doc.payload_sha256 = snapshot.payloadSha256(doc);
  const signature = signing.sign(KEYRING, "c0-test-publish-02", signing.SCOPE_PUBLISH, signing.DOMAIN_SIG_SNAPSHOT, activation.signatureContext(doc));
  const c = { ...base, doc, bytes: jsonc.canonicalBytes(doc), transport: { key_id: "c0-test-publish-02", signature } };

  const refused = await STAGE(deps(pool, { now: c.now, policy: c.policy, env: "staging" }), c);
  assert.deepEqual(body(refused).detail.rules, ["envelope.data_label_environment"]);
  assert.equal(await scalar(pool, "SELECT count(*)::int FROM site_generation"), 0);

  const flow = await fullFlow(pool, c, { env: "production", policy: PROD_POLICY });
  assert.equal(flow.activated.headers["x-c0-outcome"], "ACTIVATED", Buffer.from(flow.activated.body).toString());
  assert.equal(await scalar(pool, "SELECT count(*)::int FROM site_generation WHERE status = 'ACTIVE'"), 1);
  assert.equal(await scalar(pool, "SELECT payload_sha256 FROM site_generation WHERE status = 'ACTIVE'"), doc.payload_sha256);
});

test("ordre : une faute de forme (F_SIMPLE_READY.buy_price_leak) prime ; une faute sémantique (F_FULL_CORRUPT.category_unknown) ne passe pas avant", async () => {
  const shape = loadCase("F_SIMPLE_READY.buy_price_leak");
  const r1 = await STAGE(deps(pool, { now: shape.now, policy: PROD_POLICY, env: "production" }), shape);
  assert.deepEqual(body(r1).detail.rules, shape.verdict.expect["detail.rules"]);
  assert.equal(body(r1).stage, "shape");
  const sem = loadCase("F_FULL_CORRUPT.category_unknown");
  const r2 = await STAGE(deps(pool, { now: sem.now, policy: PROD_POLICY, env: "production" }), sem);
  assert.deepEqual(body(r2).detail.rules, ["envelope.data_label_environment"]);
  // en staging, le même document donne bien le verdict C0 de la fixture
  const r3 = await STAGE(deps(pool, { now: sem.now, policy: sem.policy, env: "staging" }), sem);
  assert.deepEqual(outcomeOf(r3), { accepted: false, outcome: sem.verdict.outcome, error_codes: sem.verdict.error_codes });
});
