// Famille 18 — plafond de retraits RETIRÉ (décision Owner #130, 19/12 ; contrat C0 Factory 20ba45193, §8.4) : aucun blocage chiffré.
// Avant : SITE_WITHDRAWAL_HOLD_POLICY exigée, `null` hors staging refusait le DÉMARRAGE (DF-0090). Désormais la variable n'est plus
// exigée ; si elle reste posée (le retour vers l'ancien site 0516ddbd l'exige), elle est IGNORÉE : le receiver passe toujours une
// politique nulle à l'évaluateur C0. Les autres erreurs de configuration restent refusées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KEYRING_PATH, ROOT, config } from "./helpers.mjs";

const NULLS = { max_withdrawals_without_release: null, released_expected_withdrawals_digest: null };
const BASE = { SITE_KEYRING_PATH: KEYRING_PATH, SITE_ACK_KEY_ID: "c0-test-ack-01" };

test("démarrage sans la variable, en staging comme en production : configuration valide, politique nulle", () => {
  for (const siteEnv of ["staging", "production"]) {
    const c = config.loadReceiverConfig({ ...BASE, SITE_ENV: siteEnv });
    assert.equal(c.env, siteEnv);
    assert.deepEqual({ ...c.policy }, NULLS);
  }
});

test("ancienne valeur encore posée (entier, null en production, mal formée) : ignorée, politique nulle, aucun refus", () => {
  for (const raw of ['{"max_withdrawals_without_release":5,"released_expected_withdrawals_digest":null}', JSON.stringify(NULLS), "{not json",
    '{"max_withdrawals_without_release":-1,"released_expected_withdrawals_digest":null}', '{"max_withdrawals_without_release":5,"released_expected_withdrawals_digest":"' + "a".repeat(64) + '"}']) {
    const c = config.loadReceiverConfig({ ...BASE, SITE_ENV: "production", SITE_WITHDRAWAL_HOLD_POLICY: raw });
    assert.deepEqual({ ...c.policy }, NULLS, raw);
  }
});

test("plus aucun contrôle de démarrage lié au plafond ; les autres erreurs de configuration restent refusées", () => {
  for (const name of ["parsePolicy", "startupPolicyRefusal", "enforceStartupPolicy"]) assert.equal(config[name], undefined, `${name} retiré`);
  assert.doesNotMatch(readFileSync(join(ROOT, "instrumentation.ts"), "utf8"), /enforceStartupPolicy|SITE_WITHDRAWAL_HOLD_POLICY/);
  assert.throws(() => config.loadReceiverConfig({ ...BASE, SITE_ENV: "staging", SITE_KEYRING_PATH: undefined }), config.ReceiverConfigError);
  assert.throws(() => config.loadReceiverConfig({ ...BASE, SITE_ENV: "staging", SITE_ACK_KEY_ID: "c0-test-publish-02" }), config.ReceiverConfigError);
  assert.throws(() => config.loadReceiverConfig({ ...BASE, SITE_ENV: "prod" }), config.ReceiverConfigError);
});
