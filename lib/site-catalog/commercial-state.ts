/**
 * État commercial d'un article publié (contrat c0v2, Factory ee4a7f8e1 ; décision de l'Owner du 18/12/2026).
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

/** Message d'une ligne de panier (panier et tiroir) dont l'article a cet état : ce qui reste possible. La commande est fermée par le serveur (aucune fenêtre). */
export const COMMERCIAL_STATE_LINE_MESSAGE: Readonly<Record<CommercialState, string>> = Object.freeze({
  on_request: "Prix sur demande : demandez un devis pour cet article.",
  unavailable: "Temporairement indisponible : commande impossible, devis possible.",
});

/** Traduction des codes d'une ligne : « aucune fenêtre » devient le message de l'état quand l'article en a un ; sinon la traduction habituelle. */
export function commercialMessage(state: CommercialState | null | undefined, message: (code: string) => string): (code: string) => string {
  return (code) => (state && code === "PRICE_WINDOW_UNAVAILABLE" ? COMMERCIAL_STATE_LINE_MESSAGE[state] : message(code));
}
