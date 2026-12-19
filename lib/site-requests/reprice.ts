/**
 * Q18-035, décision Owner : plus de garde-fou visible « prix vérifiés ». Avant l'appel au C0 (gelé, inchangé), le site réécrit les
 * MONTANTS et la SÉQUENCE de la requête d'un devis ou d'une commande avec les prix du serveur ; clés d'article, axes, quantités, contact
 * et message restent ceux du navigateur. Aucun montant du navigateur n'est retenu.
 * - Clé d'idempotence déjà au registre : les montants viennent du reçu gardé (rejeu identique, même reçu, même après un changement de prix).
 * - Sinon : `selectPriceIn` sur la génération servie, à l'instant de la demande. Une ligne sans prix possible (article absent, écarté,
 *   remplacé, variante inconnue, sans fenêtre) est laissée telle quelle : le C0 la refuse, sans prix.
 * - Devis : une ligne envoyée sans prix reste sans prix ; une ligne « prix sur devis » (fenêtre `rq-`) part sans prix affiché, ce qui
 *   revient au même reçu et rend le rejeu reconstructible.
 * Pur : aucune base, aucun réseau.
 */
import { selectPriceIn, type Generation } from "../../c0/ts/src/business";
import { centsToMoney, isCount, moneyCents } from "../../c0/ts/src/formats";
import { canonicalBytes, isObject, type Json, type JsonObject } from "../../c0/ts/src/jsonc";
import { isQuoteOnlyRate } from "../site-catalog/quote-only";

export type Repriced = { request: JsonObject; lines: number; requestSequence: Json; servedSequence: Json };

const decoder = new TextDecoder();
const lineId = (key: Json | undefined, axes: Json | undefined): string => `${String(key)}|${decoder.decode(canonicalBytes(axes ?? null))}`;

function wellFormed(request: JsonObject): request is JsonObject & { lines: JsonObject[] } {
  return Array.isArray(request["lines"]) && (request["lines"] as Json[]).every((l) => isObject(l) && typeof l["public_item_key"] === "string" && isObject(l["variant_axes"] as Json) && isCount(l["quantity"], 1));
}

export function repriceRequest(kind: "order" | "quote_request", request: JsonObject, gen: Generation, stored: JsonObject | null, nowUtc: string): Repriced {
  const unchanged: Repriced = { request, lines: 0, requestSequence: request["catalogue_sequence"] ?? null, servedSequence: request["catalogue_sequence"] ?? null };
  if (!wellFormed(request)) return unchanged;
  const kept = new Map<string, JsonObject>();
  if (stored !== null && Array.isArray(stored["lines"])) for (const l of stored["lines"] as JsonObject[]) kept.set(lineId(l["public_item_key"], l["variant_axes"]), l);
  const price = (l: JsonObject): { rate_id: string; unit_amount: string } | null => {
    if (stored !== null) {
      const r = kept.get(lineId(l["public_item_key"], l["variant_axes"]));
      return r !== undefined && typeof r["rate_id"] === "string" && typeof r["unit_amount"] === "string" ? { rate_id: r["rate_id"], unit_amount: r["unit_amount"] } : null;
    }
    const selected = selectPriceIn(gen, l["public_item_key"] as Json, l["variant_axes"] as Json, l["quantity"] as Json, nowUtc).selection;
    return selected === null ? null : { rate_id: selected["rate_id"] as string, unit_amount: selected["unit_amount"] as string };
  };
  const served = stored !== null ? (stored["catalogue_sequence"] ?? null) : gen.sequence;
  let changed = 0;

  if (kind === "order") {
    const lines = request.lines.map((l): JsonObject => {
      const p = price(l);
      if (p === null) return l;
      const lineTotal = centsToMoney((moneyCents(p.unit_amount) as bigint) * BigInt(l["quantity"] as number));
      if (l["rate_id"] !== p.rate_id || l["unit_amount"] !== p.unit_amount || l["line_total"] !== lineTotal) changed += 1;
      return { ...l, rate_id: p.rate_id, unit_amount: p.unit_amount, line_total: lineTotal };
    });
    // Total = somme des lignes telles qu'envoyées au C0 : une ligne sans prix possible est refusée pour sa propre raison, jamais « prix changé ».
    const cents = lines.map((l) => moneyCents(l["line_total"]));
    const out: JsonObject = { ...request, lines, catalogue_sequence: served };
    if (cents.every((c): c is bigint => c !== null)) out["total_amount"] = centsToMoney(cents.reduce((sum, c) => sum + c, 0n));
    return { request: out, lines: changed, requestSequence: request["catalogue_sequence"] ?? null, servedSequence: served };
  }

  // Devis : seules les lignes envoyées avec un prix affiché sont rechiffrées.
  const lines = request.lines.map((l): JsonObject => {
    const shown = l["displayed"];
    if (shown === null || !isObject(shown as Json)) return l;
    let displayed: JsonObject | null;
    if (stored !== null) {
      const r = kept.get(lineId(l["public_item_key"], l["variant_axes"]));
      if (r === undefined) return l;
      displayed = r["priced"] === true ? { rate_id: r["rate_id"] as Json, unit_amount: r["unit_amount"] as Json } : null;
    } else {
      const p = price(l);
      if (p === null) return l;
      displayed = isQuoteOnlyRate(p.rate_id) ? null : { rate_id: p.rate_id, unit_amount: p.unit_amount };
    }
    const before = shown as JsonObject;
    if (displayed === null || before["rate_id"] !== displayed["rate_id"] || before["unit_amount"] !== displayed["unit_amount"]) changed += 1;
    return { ...l, displayed };
  });
  const anyShown = lines.some((l) => l["displayed"] !== null);
  const sequence = anyShown ? served : request.lines.some((l) => l["displayed"] !== null) ? null : (request["catalogue_sequence"] ?? null);
  return { request: { ...request, lines, catalogue_sequence: sequence }, lines: changed, requestSequence: request["catalogue_sequence"] ?? null, servedSequence: sequence };
}
