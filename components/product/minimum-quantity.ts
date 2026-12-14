/** Plus petit palier publié : aide à la saisie uniquement, le serveur reste l'autorité. */
export function minimumQuantity(rows: readonly { tier_quantity: number }[]): number {
  const tiers = rows.map((row) => row.tier_quantity).filter((n) => Number.isSafeInteger(n) && n >= 1);
  return tiers.length ? Math.min(...tiers) : 1;
}

/** Verdict d'une quantité saisie : un entier écrit tel quel, entre le minimum et le plafond ; sinon pourquoi (« entière » ou « minimum »). */
export type QuantityVerdict = { ok: true; quantity: number } | { ok: false; reason: "integer" | "minimum" };

/**
 * LA lecture des quantités de la fiche, produit et accessoires (B05, relecture PARCOURS) : jamais nettoyée (espace, virgule, signe, vide = « entière »),
 * jamais transformée. Sous le minimum : « minimum » quand il dépasse 1 (zéro compris), sinon « entière ». `max` : le plafond du panier (MAX_QUANTITY).
 */
export function readQuantity(raw: string, minimum: number, max: number): QuantityVerdict {
  if (!/^\d{1,7}$/.test(raw)) return { ok: false, reason: "integer" };
  const quantity = Number(raw);
  if (quantity > max) return { ok: false, reason: "integer" };
  if (quantity < 1 || quantity < minimum) return { ok: false, reason: minimum > 1 ? "minimum" : "integer" };
  return { ok: true, quantity };
}

/** Le message près du champ pour un verdict refusé : le même pour le produit et pour chaque accessoire. */
export function quantityMessage(reason: "integer" | "minimum", minimum: number): string {
  return reason === "minimum" ? `Quantité minimale : ${minimum}` : `Saisissez une quantité entière entre ${Math.max(1, minimum)} et 1 000 000.`;
}
