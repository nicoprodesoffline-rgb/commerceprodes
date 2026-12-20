/**
 * Le libellé d'une Famille sans prix « à partir de », selon sa raison (`familyUnpriced`, listing-price.ts) : seule source des cartes, de l'accueil, des favoris,
 * de la recherche et de l'en-tête du PDF (lot E2, décision de l'Owner du 18/12 et règles d'EC). Les deux états commerciaux viennent de l'aide
 * (`COMMERCIAL_STATE_LABEL`), « Sur devis » et « Prix non disponible » de `unpricedLabel`. Module à part : format.ts reste une feuille sans dépendance.
 */
import { unpricedLabel } from "@/components/site/format";
import { COMMERCIAL_STATE_LABEL } from "./commercial-state";
import type { UnpricedReason } from "./listing-price";

export function unpricedReasonLabel(reason: UnpricedReason): string {
  if (reason === "ON_REQUEST") return COMMERCIAL_STATE_LABEL.on_request;
  if (reason === "TEMP_UNAVAILABLE") return COMMERCIAL_STATE_LABEL.unavailable;
  return unpricedLabel(reason === "QUOTE_ONLY" ? ["QUOTE_ONLY"] : [])!;
}
