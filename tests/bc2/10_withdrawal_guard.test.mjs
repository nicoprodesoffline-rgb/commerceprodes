// Famille 10 — garde de retraits (C0 §8.4). Décision Owner #130 (19/12), contrat Factory 20ba45193 : plus aucun plafond chiffré.
// Beaucoup de retraits EXPLIQUÉS (déclarés dans expected_withdrawals) -> activé ; un retrait NON expliqué reste en attente (STAGE_HOLD
// UNEXPLAINED_WITHDRAWALS). Cas rejoués : legit_withdrawals_listed, massive_listed_over_policy (18 déclarés, ancienne politique 5),
// massive_listed_released, massive_withdrawal_unexplained.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { KEYRING_PATH, activateBase, body, config, fullFlow, http, loadCase, newPool, outcomeOf, pointer, resetDb } from "./helpers.mjs";

let pool;
before(async () => { pool = newPool(); });
after(async () => { await pool.end(); });

test("F_FULL_CORRUPT.legit_withdrawals_listed : politique null en staging -> activation (fail-open explicite)", async () => {
  await resetDb();
  await activateBase(pool);
  const c = loadCase("F_FULL_CORRUPT.legit_withdrawals_listed");
  assert.equal(c.policy.max_withdrawals_without_release, null);
  const flow = await fullFlow(pool, c, { env: "staging" });
  assert.equal(flow.activated.headers["x-c0-outcome"], "ACTIVATED");
});

test("F_FULL_CORRUPT.massive_listed_over_policy : 18 retraits déclarés au-delà de l'ancienne politique (5) -> ACTIVATED ; massive_listed_released : même verdict", async () => {
  await resetDb();
  await activateBase(pool);
  const many = loadCase("F_FULL_CORRUPT.massive_listed_over_policy");
  assert.deepEqual(many.policy, { max_withdrawals_without_release: 5, released_expected_withdrawals_digest: null });
  assert.equal(many.doc.coverage.expected_withdrawals.length, 18);
  assert.equal(many.verdict.outcome, "ACTIVATED");
  const ptr = await pointer(pool);
  const flow = await fullFlow(pool, many);
  assert.equal(flow.activated.headers["x-c0-outcome"], "ACTIVATED");
  assert.notDeepEqual(await pointer(pool), ptr, "la nouvelle génération est active");
  const released = loadCase("F_FULL_CORRUPT.massive_listed_released");
  assert.equal(released.verdict.outcome, "ACTIVATED", "la libération ne décide plus rien");
});

test("F_FULL_CORRUPT.massive_withdrawal_unexplained : retrait non expliqué -> toujours STAGE_HOLD UNEXPLAINED_WITHDRAWALS, pointeur inchangé", async () => {
  await resetDb();
  await activateBase(pool);
  const c = loadCase("F_FULL_CORRUPT.massive_withdrawal_unexplained");
  assert.equal(c.verdict.outcome, "STAGE_HOLD");
  const ptr = await pointer(pool);
  const flow = await fullFlow(pool, c);
  assert.equal(flow.activated.status, 202);
  assert.deepEqual(outcomeOf(flow.activated), { accepted: false, outcome: "STAGE_HOLD", error_codes: c.verdict.error_codes });
  assert.equal(body(flow.activated).hold_reason, "UNEXPLAINED_WITHDRAWALS");
  assert.deepEqual(await pointer(pool), ptr);
});

test("configuration invalide (trousseau absent) -> erreur de configuration ; le receiver n'active rien (la variable du plafond n'en est plus une cause)", async () => {
  const env = { SITE_ENV: "production", SITE_KEYRING_PATH: "", SITE_ACK_KEY_ID: "c0-test-ack-01" };
  assert.throws(() => config.loadReceiverConfig(env), config.ReceiverConfigError);
  assert.equal(config.loadReceiverConfig({ ...env, SITE_KEYRING_PATH: KEYRING_PATH, SITE_WITHDRAWAL_HOLD_POLICY: JSON.stringify({ max_withdrawals_without_release: null, released_expected_withdrawals_digest: null }) }).env, "production", "null en production : ignoré");

  // Par la route : l'adaptateur HTTP refuse avant tout accès au receiver.
  const saved = { ...process.env };
  Object.assign(process.env, env, { SITE_DATABASE_URL: process.env.SITE_TEST_DATABASE_URL });
  try {
    let invoked = false;
    const res = await http.handle("ACTIVATE", async () => { invoked = true; throw new Error("ne doit pas être appelé"); });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).transport_error, "RECEIVER_CONFIG_INVALID");
    assert.equal(invoked, false);
  } finally {
    for (const k of Object.keys(env).concat("SITE_DATABASE_URL")) delete process.env[k];
    Object.assign(process.env, saved);
  }
});
