/**
 * Émission de `site_events.publication.v1` (contrat §4, §6) : ce que le SITE a mis de côté en lisant la génération ACTIVE, écrit dans la
 * boîte d'envoi des événements (`site_outbox_event`) depuis le chemin de lecture.
 * - Éteinte par défaut : `SITE_SET_ASIDE_EVENTS_ENABLED` vide (ou toute autre valeur que « 1 ») = rien n'est écrit.
 * - Une émission par processus et par (catalogue_sequence, list_sha256) ; `INSERT … ON CONFLICT DO NOTHING` : des lectures simultanées,
 *   ou plusieurs processus, ne font qu'une ligne par partie. Liste vide émise aussi.
 * - Un échec d'écriture ne bloque JAMAIS l'affichage : l'écriture part à côté de la lecture, son échec est journalisé (code seulement)
 *   et réessayé à une lecture suivante, au plus une fois par `RETRY_AFTER_MS`. Jamais à chaque requête.
 * - Chaque partie est relue par le validateur du contrat avant d'être écrite : un événement que la Factory refuserait n'est pas écrit.
 */
import type { Pool } from "pg";
import type { SetAsideEntry } from "./set-aside";
import { EVENT_TYPE, CONTRACT_VERSION, buildSetAsideEvents, listDigest, validateEvent } from "./set-aside-event";

export const RETRY_AFTER_MS = 60 * 1000;

export function setAsideEventsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env["SITE_SET_ASIDE_EVENTS_ENABLED"] === "1";
}

const done = new Set<string>();
const failedAt = new Map<string, number>();
const inflight = new Map<string, Promise<void>>();
const defaultClock = (): number => Date.now();
let clock: () => number = defaultClock;

/** Horloge des nouveaux essais (tests seulement). */
export function setSetAsideEmissionClock(now: () => number): void {
  clock = now;
}

/** Oublie ce que ce processus a émis (tests : simule un autre processus ou un redémarrage). */
export function resetSetAsideEmissions(): void {
  done.clear();
  failedAt.clear();
  inflight.clear();
  clock = defaultClock;
}

/** Attend les écritures en cours (tests, arrêt propre). */
export async function settleSetAsideEmissions(): Promise<void> {
  await Promise.all([...inflight.values()]);
}

const utcSecond = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[A-Z0-9_]{1,32}$/.test(code) ? code : "ERROR";
};

async function write(pool: Pool, input: { catalogueSequence: number; payloadSha256: string; entries: SetAsideEntry[] }): Promise<void> {
  const parts = buildSetAsideEvents({ ...input, createdAtUtc: utcSecond(clock()) });
  for (const part of parts) {
    const verdict = validateEvent(part.bytes, []);
    if (verdict.outcome !== "APPLY") throw Object.assign(new Error("événement refusé par le validateur du contrat"), { code: "EVENT_INVALID" });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const { event, bytes } of parts) {
      await client.query(
        `INSERT INTO site_outbox_event (event_id, event_type, event_version, contract_version, created_at_utc, object_ref, idempotency_key, catalogue_sequence, payload, payload_digest, event_bytes, status)
         VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, 'PENDING') ON CONFLICT DO NOTHING`,
        [event["event_id"], EVENT_TYPE, CONTRACT_VERSION, event["created_at_utc"], event["object_ref"], event["idempotency_key"], event["catalogue_sequence"],
          JSON.stringify(event["payload"]), event["payload_digest"], Buffer.from(bytes)],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Lance (sans l'attendre) l'écriture de la liste d'une génération lue, si l'émission est allumée et que ce processus ne l'a pas déjà faite.
 * Ne lève jamais : l'affichage ne dépend pas de la boîte d'envoi.
 */
export function scheduleSetAsideEmission(pool: () => Pool, input: { catalogueSequence: number; payloadSha256: string; entries: SetAsideEntry[] }): void {
  if (!setAsideEventsEnabled()) return;
  const key = `${input.catalogueSequence}:${listDigest(input.entries)}`;
  if (done.has(key) || inflight.has(key)) return;
  const failed = failedAt.get(key);
  if (failed !== undefined && clock() - failed < RETRY_AFTER_MS && clock() >= failed) return;
  const started = (async () => {
    try {
      await write(pool(), input);
      done.add(key);
      failedAt.delete(key);
    } catch (error) {
      failedAt.set(key, clock());
      console.error(`[site-catalog] génération ${input.catalogueSequence} : liste des familles mises de côté non écrite (code=${codeOf(error)}), nouvel essai à une lecture suivante`);
    }
  })().finally(() => inflight.delete(key));
  inflight.set(key, started);
}
