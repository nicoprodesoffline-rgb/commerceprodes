/**
 * Cercle C, PR 8 : le contrat « effacer un compte » entre le site et la Factory (`site_account_erasure.v1`), côté site.
 * Jumeau exact du validateur de la Factory : mêmes codes, même premier problème, mêmes jeux partagés, recopiés à l'octet dans
 * `fixtures/site_account_erasure_v1` (empreintes dans `SHA256SUMS`). Le site écrit les lots d'ordres et vérifie les accusés.
 * Un ordre ne porte ni nom, ni e-mail, ni identifiant de compte. Tris : ordre des octets (ASCII), jamais l'ordre de la langue.
 */
export const ORDERS_VERSION = "site_account_erasure_orders.v1";
export const ACK_VERSION = "site_account_erasure_ack.v1";
const ORDERS_KEYS = ["contract_version", "orders"];
const ORDER_KEYS = ["order_id", "requested_at", "request_refs"];
const ACK_KEYS = ["contract_version", "order_id", "erased", "unknown", "done_at"];
export const MAX_ORDERS = 100;
export const MAX_REFS = 500;
const MAX_REF_LENGTH = 64;
const ORDER_ID = /^AE-[0-9]{4}-[0-9]{6}$/;
const UTC_SECOND = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})Z$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

export type Order = { order_id: string; requested_at: string; request_refs: string[] };
export type Ack = { contract_version: string; order_id: string; erased: string[]; unknown: string[]; done_at: string };
export type Problem = [code: string, path: string];
export type Validation = { verdict: string; problems: Problem[] };

/** Comparaison des octets UTF-8 (les références sont ASCII) : celle de `sorted()` en Python et de `COLLATE "C"`. */
export const byteOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function utcSecond(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const m = UTC_SECOND.exec(value);
  if (!m) return false;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d && t.getUTCHours() === h && t.getUTCMinutes() === mi && t.getUTCSeconds() === s && y >= 1;
}

function members(document: unknown, keys: string[], path: string, add: (c: string, p: string) => void): document is Record<string, unknown> {
  if (!isObject(document)) { add("NOT_AN_OBJECT", path); return false; }
  const present = Object.keys(document);
  for (const key of present.filter((k) => !keys.includes(k)).sort(byteOrder)) add("KEY_UNKNOWN", `${path}.${key}`);
  for (const key of keys) if (!present.includes(key)) add("KEY_MISSING", `${path}.${key}`);
  return present.length === keys.length && keys.every((k) => present.includes(k));
}

function refs(value: unknown, path: string, add: (c: string, p: string) => void): string[] | null {
  if (!Array.isArray(value) || !value.every((r) => typeof r === "string")) { add("REFS_INVALID", path); return null; }
  if (value.length > MAX_REFS) { add("REFS_TOO_MANY", path); return null; }
  const bad = value.findIndex((r: string) => r.length > MAX_REF_LENGTH || !REF.test(r));
  if (bad >= 0) { add("REFS_INVALID", `${path}[${bad}]`); return null; }
  if (new Set(value).size !== value.length) { add("REF_DUPLICATE", path); return null; }
  const sorted = [...value].sort(byteOrder);
  if (sorted.some((r, i) => r !== value[i])) { add("REFS_UNSORTED", path); return null; }
  return value as string[];
}

const verdict = (problems: Problem[]): Validation => ({ verdict: problems[0]?.[0] ?? "ACCEPTED", problems });

/** Le lot que le site donne : `{contract_version, orders}`, 100 ordres au plus, triés par `order_id`. Un ordre mauvais refuse tout. */
export function validateErasureOrders(document: unknown): Validation {
  const problems: Problem[] = [];
  const add = (c: string, p: string) => { problems.push([c, p]); };
  if (!members(document, ORDERS_KEYS, "$", add)) return verdict(problems);
  if (document["contract_version"] !== ORDERS_VERSION) add("VERSION_UNKNOWN", "$.contract_version");
  const orders = document["orders"];
  if (!Array.isArray(orders)) { add("ORDERS_INVALID", "$.orders"); return verdict(problems); }
  if (orders.length > MAX_ORDERS) { add("ORDERS_TOO_MANY", "$.orders"); return verdict(problems); }
  const ids: string[] = [];
  orders.forEach((order: unknown, index: number) => {
    const path = `$.orders[${index}]`;
    if (!members(order, ORDER_KEYS, path, add)) return;
    const id = order["order_id"];
    if (typeof id !== "string" || !ORDER_ID.test(id)) add("ORDER_ID_INVALID", `${path}.order_id`); else ids.push(id);
    if (!utcSecond(order["requested_at"])) add("DATE_INVALID", `${path}.requested_at`);
    refs(order["request_refs"], `${path}.request_refs`, add);
  });
  if (!problems.length) {
    if (new Set(ids).size !== ids.length) add("ORDER_DUPLICATE", "$.orders");
    else if ([...ids].sort(byteOrder).some((id, i) => id !== ids[i])) add("ORDERS_UNSORTED", "$.orders");
  }
  return verdict(problems);
}

/** Ce que le site vérifie avant de fermer `order` : la forme, l'ordre, et `erased` ∪ `unknown` = ses références, sans recouvrement. */
export function validateErasureAck(document: unknown, order: Pick<Order, "order_id" | "request_refs">): Validation {
  const problems: Problem[] = [];
  const add = (c: string, p: string) => { problems.push([c, p]); };
  if (!members(document, ACK_KEYS, "$", add)) return verdict(problems);
  if (document["contract_version"] !== ACK_VERSION) add("VERSION_UNKNOWN", "$.contract_version");
  if (document["order_id"] !== order.order_id) add("ORDER_ID_MISMATCH", "$.order_id");
  if (!utcSecond(document["done_at"])) add("DATE_INVALID", "$.done_at");
  const erased = refs(document["erased"], "$.erased", add);
  const unknown = refs(document["unknown"], "$.unknown", add);
  if (erased !== null && unknown !== null) {
    const asked = new Set(order.request_refs);
    const union = new Set([...erased, ...unknown]);
    if (erased.some((r) => unknown.includes(r)) || union.size !== asked.size || [...union].some((r) => !asked.has(r))) add("ACK_REFS_MISMATCH", "$");
  }
  return verdict(problems);
}
