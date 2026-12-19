/**
 * Configuration du receiver SITE (BC2). Toute configuration invalide = erreur explicite :
 * le receiver refuse alors chaque opération (HTTP 503 `RECEIVER_CONFIG_INVALID`), il n'active rien.
 *
 *   SITE_ENV                     staging | production (obligatoire)
 *   SITE_KEYRING_PATH            chemin du trousseau C0 (obligatoire, aucune valeur par défaut ;
 *                                tests : c0/fixtures/keys/test_keyring.json, secrets TEST_SECRET_NOT_FOR_PRODUCTION)
 *   SITE_ACK_KEY_ID              clé de scope activation_ack, statut ACTIVE (ex. c0-test-ack-01)
 *
 * Plafond de retraits RETIRÉ (décision Owner #130, 19/12 ; C0 §8.4, Factory 20ba45193) : aucun blocage chiffré.
 * `SITE_WITHDRAWAL_HOLD_POLICY` n'est plus exigée ; si elle reste posée (l'ancien site 0516ddbd l'exige pour un retour
 * arrière), elle est IGNORÉE. L'évaluateur C0 reçoit toujours une politique nulle, qui ne décide rien.
 */
import { readFileSync } from "node:fs";
import { isToken } from "../../c0/ts/src/formats";
import { isObject, parseBytes, type Json, type JsonObject } from "../../c0/ts/src/jsonc";
import { SCOPE_ACK, findKey } from "../../c0/ts/src/signing";

export type SiteEnv = "staging" | "production";

export interface ReceiverConfig {
  env: SiteEnv;
  keyring: Json;
  ackKeyId: string;
  /** Politique passée à evaluatePublication : toujours nulle (plafond retiré, Owner #130). */
  policy: JsonObject;
}

export class ReceiverConfigError extends Error {
  readonly code = "RECEIVER_CONFIG_INVALID";
}

const MAX_CONFIG_BYTES = 1024 * 1024;
/** Politique constante passée à l'évaluateur C0 : forme du contrat, valeurs nulles, aucun plafond. */
const NO_CAP_POLICY = Object.freeze({ max_withdrawals_without_release: null, released_expected_withdrawals_digest: null });

function fail(message: string): never {
  throw new ReceiverConfigError(message);
}

export function loadReceiverConfig(env: Record<string, string | undefined> = process.env): ReceiverConfig {
  const siteEnv = env["SITE_ENV"];
  if (siteEnv !== "staging" && siteEnv !== "production") fail("SITE_ENV doit valoir staging ou production");
  const keyringPath = env["SITE_KEYRING_PATH"];
  if (keyringPath === undefined || keyringPath === "") fail("SITE_KEYRING_PATH absente (aucune valeur par défaut)");
  let keyring: Json;
  try {
    keyring = parseBytes(readFileSync(keyringPath), MAX_CONFIG_BYTES);
  } catch {
    fail("SITE_KEYRING_PATH illisible ou JSON invalide");
  }
  if (!isObject(keyring) || !Array.isArray(keyring["keys"])) fail("trousseau sans liste keys");
  const ackKeyId = env["SITE_ACK_KEY_ID"];
  if (!isToken(ackKeyId)) fail("SITE_ACK_KEY_ID absente ou mal formée");
  const ackKey = findKey(keyring, ackKeyId);
  if (ackKey === null || ackKey["scope"] !== SCOPE_ACK || ackKey["status"] !== "ACTIVE") {
    fail("SITE_ACK_KEY_ID ne désigne pas une clé valide de scope activation_ack et de statut ACTIVE");
  }
  return { env: siteEnv, keyring, ackKeyId, policy: { ...NO_CAP_POLICY } };
}
