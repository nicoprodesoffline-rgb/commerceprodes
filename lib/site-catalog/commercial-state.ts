/**
 * État commercial d'un article publié (contrat c0v2, Factory ee4a7f8e1 ; décision de Nico du 18/12/2026).
 * - « on_request » : « Prix sur demande » — la mention et le devis, jamais le panier.
 * - « unavailable » : « Temporairement indisponible » — la fiche reste visible, le prix est masqué, le panier est fermé, le devis reste possible.
 * Un article qui a un état ne porte aucune fenêtre de prix (le contrat le garantit) ; l'état l'emporte sur la fenêtre « rq- » (quote-only.ts).
 * Une génération active publiée AVANT la clé n'a pas `commercial_state` : l'article y est vendable comme avant (null).
 */
export type CommercialState = "on_request" | "unavailable";

export const COMMERCIAL_STATE_LABEL: Readonly<Record<CommercialState, string>> = Object.freeze({
  on_request: "Prix sur demande",
  unavailable: "Temporairement indisponible",
});

/** L'état d'un article (document C0 ou Item du catalogue) ; null si aucun, absent ou hors de la liste fermée du contrat. */
export function commercialStateOf(item: { commercial_state?: unknown } | null | undefined): CommercialState | null {
  const state = item?.commercial_state;
  return state === "on_request" || state === "unavailable" ? state : null;
}
