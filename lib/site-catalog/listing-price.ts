/**
 * Prix « à partir de » d'une Famille : lecture serveur de `selectPrice` C0 (voir `listing.ts`, qui reste pur et testable sans serveur).
 * Famille mixte (V5, spec 01 §5.4 et 02 §9.2) : seuls les Items du produit principal comptent, jamais un accessoire ; la séparation est celle de la
 * fiche (`splitAccessories`), et une famille d'accessoires seuls garde son prix.
 */
import type { Catalog, Family } from "./catalog";
import { cents, type FamilyPrice } from "./listing";
import { packValue } from "./conditionnement";
import { priceRows } from "./view";
import { splitAccessories } from "./variant-choice";

export function familyPrice(catalog: Catalog, family: Family, nowUtc: string): FamilyPrice {
  let best: { amount: string; basis: string | null; c: bigint; pack: string | null; reference: string | null } | null = null;
  const schema = (family.axes ?? []).map((a) => ({ axis: a.axis_key, values: [] as string[] }));
  for (const item of splitAccessories(schema, family.items).items) {
    for (const row of priceRows(catalog.c0Generation, item, nowUtc)) {
      if (!row.selected || row.unit_amount === null) continue;
      const c = cents(row.unit_amount);
      if (c !== null && (best === null || c < best.c)) best = { amount: row.unit_amount, basis: row.tax_basis_or_status, c, pack: packValue(item.variant_axes), reference: row.reference_amount ?? null };
    }
  }
  return best === null ? null : { amount: best.amount, basis: best.basis, ...(best.pack !== null ? { pack: best.pack } : {}), ...(best.reference !== null ? { reference: best.reference } : {}) };
}

