/**
 * `site_events.publication.v1` (docs/contracts/site_events_publication_v1.md) : ce que le SITE a mis de côté en lisant une génération.
 * Constructeur (§3 : enveloppe aux dix clés, octets canoniques, coupe en parties de 262 144 octets au plus, événement entier) et
 * validateur (même ordre et mêmes verdicts que la référence Python de la Factory, joué sur le jeu d'essai commun de 19 cas).
 * Pur : aucune base, aucun réseau. Aucune valeur fautive, aucun nom, aucun prix : des clés publiques et un nom de règle.
 */
import { rejected, verdict, type Verdict } from "../../c0/ts/src/errors";
import * as f from "../../c0/ts/src/formats";
import { isKey } from "../../c0/ts/src/identity";
import { MalformedPayload, canonicalBytes, digest, isCanonical, isObject, parseBytes, type Json, type JsonObject } from "../../c0/ts/src/jsonc";
import type { SetAsideEntry } from "./set-aside";

export const CONTRACT_VERSION = "site_events.publication.v1";
export const EVENT_TYPE = "catalogue.set_aside";
export const MAX_BYTES = 256 * 1024;
export const DOMAIN_PAYLOAD = "prodes.site_events.publication.v1.payload";
export const DOMAIN_LIST = "prodes.site_events.publication.v1.list";

/** §2 : règles qui écartent une famille entière, puis celles d'une image (chaque famille qui la référence). Noms de `shapeProblem` (c0). */
export const FAMILY_RULES = [
  "family.keys", "family.public_family_key", "family.slug", "family.name", "family.description_short", "family.description_long",
  "family.primary_category_key", "family.secondary_category_keys", "family.image_main_sha256", "family.axes", "family.items",
  "item.keys", "item.public_item_key", "item.status", "item.variant_axes", "item.public_media_refs", "item.public_sell_price_windows",
  "window.keys", "window.rate_id", "window.valid_from_utc", "window.valid_until_utc", "window.quantity_min", "window.quantity_max",
  "window.unit_amount", "window.currency", "window.tax_basis_or_status", "window.offer_price_version_public",
] as const;
export const MEDIA_RULES = ["media.keys", "media.sha256", "media.mime", "media.size"] as const;
const RULES = new Set<string>([...FAMILY_RULES, ...MEDIA_RULES]);

const ENVELOPE_KEYS = ["contract_version", "event_id", "event_type", "event_version", "created_at_utc", "object_ref", "idempotency_key", "catalogue_sequence", "payload", "payload_digest"];
const PAYLOAD_KEYS = ["payload_sha256", "list_sha256", "part", "parts", "total_families", "entries"];
const ENTRY_KEYS = ["family_key", "public_item_keys", "rule"];
const CONSUMED_KEYS = ["event_id", "idempotency_key", "event_type", "payload_digest"] as const;

export const payloadDigest = (payload: Json): string => digest(DOMAIN_PAYLOAD, payload);
/** Empreinte de la liste ENTIÈRE, toutes parties réunies. */
export const listDigest = (entries: readonly SetAsideEntry[] | Json[]): string => digest(DOMAIN_LIST, entries as unknown as Json);
export const objectRef = (sequence: number, listSha256: string, part: number): string => `s${sequence}.${listSha256.slice(0, 32)}.${part}`;

// --- validateur ---------------------------------------------------------------------------------------------------------------

function entryOk(entry: Json): boolean {
  if (!f.exactKeys(entry, ENTRY_KEYS)) return false;
  const rule = entry["rule"];
  const items = entry["public_item_keys"];
  if (typeof rule !== "string" || !RULES.has(rule) || !Array.isArray(items)) return false;
  const family = entry["family_key"];
  return (family === null || isKey(family, "family")) && items.every((key) => isKey(key, "item"));
}

const sortedUnique = (values: string[]): string[] => [...new Set(values)].sort();
const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((value, i) => value === b[i]);

/** `family_key` croissant et unique, `null` en dernier ; les clés d'article d'une entrée triées et uniques. */
function ordered(entries: JsonObject[]): boolean {
  const keys = entries.map((entry) => entry["family_key"] as string | null);
  const named = keys.filter((key): key is string => key !== null);
  if (!sameList(keys.slice(0, named.length), named) || !sameList(named, sortedUnique(named))) return false;
  return entries.every((entry) => sameList(entry["public_item_keys"] as string[], sortedUnique(entry["public_item_keys"] as string[])));
}

/** Règles nommées en échec (triées) ; vide quand le payload a la forme du contrat. */
export function checkPayload(payload: Json): string[] {
  if (!f.exactKeys(payload, PAYLOAD_KEYS) || !Array.isArray(payload["entries"])) return ["payload_shape"];
  if (!(f.isHex64(payload["payload_sha256"]) && f.isHex64(payload["list_sha256"]) && f.isCount(payload["total_families"]))) return ["payload_shape"];
  const part = payload["part"];
  const parts = payload["parts"];
  const entries = payload["entries"] as Json[];
  if (!(f.isCount(parts, 1) && f.isCount(part, 1, parts as number))) return ["parts"];
  if (!entries.every(entryOk)) return ["entry_shape"];
  if (!ordered(entries as JsonObject[])) return ["entries_order"];
  // une partie porte toute la liste ; de plusieurs, aucune n'est vide et aucune ne porte plus que le total
  const total = payload["total_families"] as number;
  if ((parts === 1 && total !== entries.length) || ((parts as number) > 1 && !(entries.length > 0 && entries.length < total))) return ["parts"];
  return [];
}

export type ConsumedRecord = { event_id: string; idempotency_key: string; event_type: string; payload_digest: string };
export type EventVerdict = Verdict & { record: ConsumedRecord | null; detail: { rules: string[] } };

/** Cet événement relevé peut-il être appliqué (une fois), est-ce un rejeu, ou est-il refusé ? Même ordre que v1 et v2. */
export function validateEvent(eventBytes: Uint8Array, consumed: readonly ConsumedRecord[]): EventVerdict {
  const stop = (codes: string[], rules: string[] = []): EventVerdict => ({ ...rejected(codes), record: null, detail: { rules: [...rules].sort() } });
  let event: Json;
  try {
    event = parseBytes(eventBytes, MAX_BYTES);
  } catch (error) {
    if (error instanceof MalformedPayload) return stop(["PAYLOAD_MALFORMED"]);
    throw error;
  }
  if (!isCanonical(eventBytes, event)) return stop(["INTEGRITY_MISMATCH"]);
  if (!isObject(event)) return stop(["EVENT_PAYLOAD_INVALID"]);
  if (event["contract_version"] !== CONTRACT_VERSION) return stop(["SCHEMA_UNSUPPORTED"]);
  const envelopeOk = f.exactKeys(event, ENVELOPE_KEYS) && f.isToken(event["event_id"]) && f.isToken(event["object_ref"])
    && f.isToken(event["event_type"]) && f.isInt(event["event_version"]) && f.isUtc(event["created_at_utc"])
    && f.matches(f.IDEMPOTENCY_KEY, event["idempotency_key"]) && f.isCount(event["catalogue_sequence"], 1)
    && isObject(event["payload"]) && f.isHex64(event["payload_digest"])
    && event["idempotency_key"] === `${event["event_type"] as string}:${event["object_ref"] as string}`;
  if (!envelopeOk) return stop(["EVENT_PAYLOAD_INVALID"], ["envelope_shape"]);
  if (event["event_type"] !== EVENT_TYPE) return stop(["EVENT_TYPE_UNKNOWN"]);
  if (event["event_version"] !== 1) return stop(["SCHEMA_UNSUPPORTED"]);
  const payload = event["payload"] as JsonObject;
  const failed = checkPayload(payload);
  if (failed.length > 0) return stop(["EVENT_PAYLOAD_INVALID"], failed);
  if (event["object_ref"] !== objectRef(event["catalogue_sequence"] as number, payload["list_sha256"] as string, payload["part"] as number)) {
    return stop(["EVENT_PAYLOAD_INVALID"], ["envelope_shape"]);
  }
  if (payloadDigest(payload) !== event["payload_digest"] || (payload["parts"] === 1 && listDigest(payload["entries"] as Json[]) !== payload["list_sha256"])) {
    return stop(["INTEGRITY_MISMATCH"]);
  }
  const record = Object.fromEntries(CONSUMED_KEYS.map((key) => [key, event[key]])) as unknown as ConsumedRecord;
  for (const entry of consumed) {
    const sameKey = entry.idempotency_key === event["idempotency_key"];
    if (sameKey || entry.event_id === event["event_id"]) {
      if (sameKey && entry.event_type === event["event_type"] && entry.payload_digest === event["payload_digest"]) {
        return { ...verdict(true, "DUPLICATE_NOOP", ["EVENT_DUPLICATE_NOOP"]), record: entry, detail: { rules: [] } };
      }
      return stop(["EVENT_IDEMPOTENCY_CONFLICT"]);
    }
  }
  return { ...verdict(true, "APPLY"), record, detail: { rules: [] } };
}

// --- constructeur -------------------------------------------------------------------------------------------------------------

export type BuiltSetAsideEvent = { event: JsonObject; bytes: Uint8Array };

function build(sequence: number, payloadSha256: string, listSha256: string, part: number, parts: number, total: number, entries: SetAsideEntry[], createdAtUtc: string): BuiltSetAsideEvent {
  const payload: JsonObject = { payload_sha256: payloadSha256, list_sha256: listSha256, part, parts, total_families: total, entries: entries as unknown as Json[] };
  const ref = objectRef(sequence, listSha256, part);
  const event: JsonObject = {
    contract_version: CONTRACT_VERSION,
    event_id: `SA-${ref}`,
    event_type: EVENT_TYPE,
    event_version: 1,
    created_at_utc: createdAtUtc,
    object_ref: ref,
    idempotency_key: `${EVENT_TYPE}:${ref}`,
    catalogue_sequence: sequence,
    payload,
    payload_digest: payloadDigest(payload),
  };
  return { event, bytes: canonicalBytes(event) };
}

/**
 * Les parties de l'événement pour la liste complète d'une génération lue (liste vide comprise : `entries: []`, `parts: 1`).
 * Coupe entre deux familles pour que chaque événement canonique ENTIER tienne en 262 144 octets. Le payload ne porte aucune heure :
 * une relecture redonne le même `payload_digest` et la même clé d'idempotence. `event_id` dérive de `object_ref` (même contenu, même id).
 * Une famille seule qui ne tiendrait pas dans une partie : erreur (rien n'est émis), jamais une famille coupée.
 */
export function buildSetAsideEvents(input: { catalogueSequence: number; payloadSha256: string; entries: SetAsideEntry[]; createdAtUtc: string }): BuiltSetAsideEvent[] {
  const { catalogueSequence: sequence, payloadSha256, entries, createdAtUtc } = input;
  const listSha256 = listDigest(entries);
  const total = entries.length;
  const whole = build(sequence, payloadSha256, listSha256, 1, 1, total, entries, createdAtUtc);
  if (whole.bytes.length <= MAX_BYTES) return [whole];
  // Découpe gloutonne, mesurée avec les plus grands numéros possibles (part = parts = total) : les numéros réels ne sont jamais plus longs.
  const groups: SetAsideEntry[][] = [];
  let current: SetAsideEntry[] = [];
  for (const entry of entries) {
    const candidate = [...current, entry];
    if (build(sequence, payloadSha256, listSha256, total, total, total, candidate, createdAtUtc).bytes.length <= MAX_BYTES) {
      current = candidate;
      continue;
    }
    if (current.length === 0) throw new Error("set_aside : une famille seule dépasse la taille d'un événement");
    groups.push(current);
    current = [entry];
    if (build(sequence, payloadSha256, listSha256, total, total, total, current, createdAtUtc).bytes.length > MAX_BYTES) {
      throw new Error("set_aside : une famille seule dépasse la taille d'un événement");
    }
  }
  if (current.length > 0) groups.push(current);
  return groups.map((group, i) => build(sequence, payloadSha256, listSha256, i + 1, groups.length, total, group, createdAtUtc));
}
