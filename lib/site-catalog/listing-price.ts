/**
 * Prix « à partir de » d'une Famille : lecture serveur de `selectPrice` C0 (voir `listing.ts`, qui reste pur et testable sans serveur).
 * Famille mixte (V5, spec 01 §5.4 et 02 §9.2) : seuls les Items du produit principal comptent, jamais un accessoire ; la séparation est celle de la
 * fiche (`splitAccessories`), et une famille d'accessoires seuls garde son prix.
 * Le seuil (« Dès N ») est le palier de la ligne que `selectPrice` a retenue pour ce prix, jamais un calcul ; le minimum est le plus petit palier publié
 * des Items du produit (la même règle que la quantité de départ de la fiche, `minimumQuantity`).
 */
import type { Catalog, Family } from "./catalog";
import { cents, type FamilyPrice } from "./listing";
import { lotValue } from "./conditionnement";
import { QUOTE_ONLY_CODE } from "./quote-only";
import { commercialStateOf } from "./commercial-state";
import { priceRows } from "./view";
import { splitAccessories } from "./variant-choice";
import { minimumQuantity } from "@/components/product/minimum-quantity";

const productItems = (family: Family) =>
  splitAccessories((family.axes ?? []).map((a) => ({ axis: a.axis_key, values: [] as string[] })), family.items).items;

export function familyPrice(catalog: Catalog, family: Family, nowUtc: string): FamilyPrice {
  let best: { amount: string; basis: string | null; c: bigint; pack: string | null; reference: string | null; tier: number } | null = null;
  let minimum: number | null = null;
  for (const item of productItems(family)) {
    const rows = priceRows(catalog.c0Generation, item, nowUtc);
    if (rows.length > 0) minimum = Math.min(minimum ?? Infinity, minimumQuantity(rows));
    for (const row of rows) {
      if (!row.selected || row.unit_amount === null) continue;
      const c = cents(row.unit_amount);
      if (c !== null && (best === null || c < best.c)) best = { amount: row.unit_amount, basis: row.tax_basis_or_status, c, pack: lotValue(item.variant_axes), reference: row.reference_amount ?? null, tier: row.tier_quantity };
    }
  }
  return best === null ? null : {
    amount: best.amount, basis: best.basis,
    ...(best.pack !== null ? { pack: best.pack } : {}),
    ...(best.reference !== null ? { reference: best.reference } : {}),
    ...(best.tier > 1 ? { threshold: best.tier } : {}),
    ...(minimum !== null && minimum > 1 ? { minimum } : {}),
  };
}

/**
 * Pourquoi une Famille n'a pas de prix « à partir de » (`familyPrice` = `null`). À n'appeler que pour une Famille sans prix. Ordre retenu par EC le 18/12
 * (lot E2, décision de l'Owner du 18/12 sur les états commerciaux) : « ON_REQUEST » si un Item du produit est « sur demande » ; sinon « QUOTE_ONLY » si un Item du
 * produit est publié « sur devis » (fenêtre `rq-`) ; sinon « TEMP_UNAVAILABLE » si un Item du produit est « temporairement indisponible » ; sinon
 * « UNAVAILABLE » (aucun prix en cours à cet instant : fenêtre expirée, future, ou rien de publié). Libellés : `unpricedReasonLabel` (components/site/format).
 */
export type UnpricedReason = "ON_REQUEST" | "QUOTE_ONLY" | "TEMP_UNAVAILABLE" | "UNAVAILABLE";

export function familyUnpriced(catalog: Catalog, family: Family, nowUtc: string): UnpricedReason {
  const items = productItems(family);
  if (items.some((item) => commercialStateOf(item) === "on_request")) return "ON_REQUEST";
  if (items.some((item) => priceRows(catalog.c0Generation, item, nowUtc).some((row) => row.error_codes.includes(QUOTE_ONLY_CODE)))) return "QUOTE_ONLY";
  if (items.some((item) => commercialStateOf(item) === "unavailable")) return "TEMP_UNAVAILABLE";
  return "UNAVAILABLE";
}
