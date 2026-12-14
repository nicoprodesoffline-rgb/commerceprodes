"use client";

/**
 * Cercle 5, 5.5 et 5.6 : total hors taxes, livraison, TVA et TOTAL TOUTES TAXES COMPRISES du panier, calculés avec les montants que le serveur a sélectionnés (aperçu) et le taux publié
 * par la boutique : TVA arrondie au centime, demi au-dessus, ligne par ligne. Le serveur refait ce calcul à l'envoi et refuse un total différent.
 * Une ligne « prix sur devis » ou sans prix n'est pas comptée, et le total le dit.
 * Base fiscale (03 UX-C15, décision EC du 13/12) : si une ligne chiffrée n'est pas déclarée HT, aucune TVA ni aucun TTC n'est affiché : seulement le total des lignes
 * avec sa base réelle (« base non précisée ») et une phrase qui le dit. Le calcul serveur à l'envoi n'est pas changé ici (remonté à la Factory, DF-0580).
 */
import { useMemo } from "react";
import { money } from "@/components/site/format";
import { DELIVERY_APPOINTMENT, priceDelivery, priceLine, toCents, toMoney, totals, type DeliveryOption } from "@/lib/site-requests/amounts";
import type { PreviewJson } from "@/lib/site-business/client-types";
import type { PublicCommerce } from "@/lib/site-commerce/public";

/**
 * Total des lignes chiffrées, SEULE source du montant « Total hors taxes (lignes) » du récapitulatif et du total du panier et du tiroir (décision (b) d'EC, recette
 * visuelle du 13/12) : somme en centimes entiers des `line_total` que l'aperçu renvoie pour ses lignes acceptées (validate.ts les calcule et garde le total d'un aperçu
 * partiel). Aucun prix recalculé. `null` si aucune ligne n'est chiffrée ou si une ligne acceptée n'a pas de `line_total`.
 */
export function pricedTotal(preview: PreviewJson): string | null {
  const priced = preview.lines.filter((l) => l.accepted && l.selection);
  if (priced.length === 0 || priced.some((l) => !l.line_total)) return null;
  return toMoney(priced.reduce((sum, l) => sum + toCents(l.line_total!), 0n));
}

export function taxAmounts(preview: PreviewJson, commerce: Extract<PublicCommerce, { ready: true }>, option: DeliveryOption) {
  const lines = preview.lines.map((l) => priceLine({ quantity: l.quantity, unitHt: l.accepted && l.selection ? l.selection.unit_amount : null }, commerce.tax_rate));
  const delivery = priceDelivery(option, option === DELIVERY_APPOINTMENT ? commerce.delivery.label : "Livraison incluse", commerce.delivery.amount_ht, commerce.tax_rate);
  return { lines, delivery, amounts: totals(lines, delivery, commerce.tax_rate) };
}

/** Toutes les lignes chiffrées sont déclarées HT : la TVA et le TTC peuvent être affichés. */
export function allPricedHt(preview: PreviewJson): boolean {
  return preview.lines.every((l) => !(l.accepted && l.selection) || l.selection.tax_basis_or_status === "HT");
}

export const UNQUALIFIED_NOTE = "Certains prix ne précisent pas s'ils sont hors taxes : la TVA et le total toutes taxes comprises ne sont pas calculés ici. Ils seront confirmés avec votre demande.";

const rate = (tax: string): string => tax.replace(/\.00$/, "").replace(".", ",");

/** `appointmentHint` (panier, écart (c)) : la livraison incluse rappelle l'option sur rendez-vous et son montant publié (réglage de la boutique) ; la commande, où l'on choisit, ne la répète pas. */
export function TaxTotals({ preview, commerce, option = "incluse", appointmentHint = false }: { preview: PreviewJson; commerce: Extract<PublicCommerce, { ready: true }>; option?: DeliveryOption; appointmentHint?: boolean }) {
  const { lines, delivery, amounts } = useMemo(() => taxAmounts(preview, commerce, option), [preview, commerce, option]);
  const linesTotal = pricedTotal(preview);
  // Un panier qui ne contient que des lignes « sur devis » (ou sans prix) n'a aucun montant à totaliser : jamais « 0,00 € » ni un total à zéro, seulement la demande de devis.
  if (lines.every((l) => l.line_total_ht === null)) {
    return <p className="border-t border-line bg-surface px-3 py-3 text-sm text-ink-2" data-testid="tax-totals-quote-only">Prix sur devis : aucun total n&apos;est calculé pour ces articles. Demandez un devis, nous vous répondons rapidement.</p>;
  }
  if (!allPricedHt(preview)) {
    return (
      <div className="border-t border-line bg-surface px-3 py-3 text-sm" data-testid="tax-totals-unqualified">
        <div className="flex justify-between gap-2 font-semibold"><span>Total des lignes</span><span className="tabular" data-testid="total-lines-unqualified">{linesTotal === null ? "—" : `${money(linesTotal)} (base non précisée)`}</span></div>
        {option === DELIVERY_APPOINTMENT && <div className="flex justify-between gap-2"><span>{delivery.label}</span><span className="tabular">{money(delivery.amount_ht)} HT</span></div>}
        <p className="mt-1 text-xs text-ink-2" data-testid="unqualified-note">{UNQUALIFIED_NOTE}</p>
        {amounts.excludes_quote_lines && <p className="mt-1 text-xs text-ink-2" data-testid="excludes-quote-lines">Hors lignes sur devis : leur prix n&apos;est pas compris dans ces totaux.</p>}
      </div>
    );
  }
  return (
    <dl className="border-t border-line bg-surface px-3 py-3 text-sm" data-testid="tax-totals">
      <div className="flex justify-between gap-2"><dt>Total hors taxes (lignes)</dt><dd className="tabular" data-testid="total-ht-lines">{linesTotal === null ? "—" : money(linesTotal)}</dd></div>
      <div className="flex justify-between gap-2">
        <dt>{option !== DELIVERY_APPOINTMENT && appointmentHint ? "Livraison" : delivery.label}</dt>
        <dd className="tabular" data-testid="delivery-line">{option === DELIVERY_APPOINTMENT ? `${money(delivery.amount_ht)} HT` : appointmentHint ? `incluse (sur rendez-vous : + ${money(commerce.delivery.amount_ht)} HT)` : "incluse"}</dd>
      </div>
      <div className="flex justify-between gap-2"><dt>TVA ({rate(commerce.tax_rate)} %)</dt><dd className="tabular" data-testid="total-tva">{money(amounts.total_tva)}</dd></div>
      <div className="mt-1 flex justify-between gap-2 text-base font-semibold"><dt>Total toutes taxes comprises</dt><dd className="tabular" data-testid="total-ttc" aria-live="polite">{money(amounts.total_ttc)} TTC</dd></div>
      {amounts.excludes_quote_lines && <p className="mt-1 text-xs text-ink-2" data-testid="excludes-quote-lines">Hors lignes sur devis : leur prix n&apos;est pas compris dans ces totaux.</p>}
    </dl>
  );
}
