/**
 * Q18-018 — la ligne « Moyens de paiement » de la fiche : les moyens de la commande, sous les libellés publiés, en texte seul (aucun logo, aucune marque).
 * Rien quand on ne peut pas commander : réglages de vente absents, demande en ligne fermée ou maintenance, aucun article achetable. Pur.
 */
import { PAYMENT_METHODS } from "@/lib/site-requests/fields";
import type { PublicCommerce } from "./public";

export function paymentNote(commerce: PublicCommerce, open: boolean, items: readonly { commercial_state?: unknown; rows: readonly { selected: boolean }[] }[]): string | null {
  if (!open || !commerce.ready || !items.some((i) => !i.commercial_state && i.rows.some((r) => r.selected))) return null;
  return `Moyens de paiement : ${PAYMENT_METHODS.map((m) => commerce.payment[m].label).join(" · ")}. Selon votre type de client, choisi à la commande.`;
}
