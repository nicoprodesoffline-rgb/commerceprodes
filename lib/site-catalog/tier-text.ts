/**
 * Q18-053 (tranché par Nico le 18/12) : un palier nomme toujours ce qu'il compte — des unités, ou des lots (`lot` = `lotValue`, le conditionnement publié,
 * jamais converti en unités). Module sans dépendance : la fiche, le comparateur, le studio et le PDF écrivent les quantités de la même façon.
 */
const plural = (n: number): string => (n > 1 ? "unités" : "unité");

/** La quantité d'une ligne de palier : « 2 à 4 unités », « 22 unités et plus », « 3 à 5 × Lot de 10 ». */
export function tierQuantity(min: number, max: number | null, lot: string | null): string {
  const range = max === null || min === max ? `${min}` : `${min} à ${max}`;
  const counted = lot === null ? `${range} ${plural(max ?? min)}` : `${range} × ${lot}`;
  return max === null ? `${counted} et plus` : counted;
}

/** Le seuil du prochain palier : « dès 22 unités », « dès 3 × Lot de 10 ». */
export function nextTierFrom(min: number, lot: string | null): string {
  return `dès ${tierQuantity(min, min, lot)}`;
}
