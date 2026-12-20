"use client";

import { NO_AXIS_VALUE, axisValue, money, parisDate, price, totalBasisLabel, uniformBasis } from "@/components/site/format";
import { lotValue } from "@/lib/site-catalog/conditionnement";
import { lotText } from "@/lib/site-requests/amounts";
import { shortRef } from "@/lib/site-catalog/short-ref";
import { ReceiptAmounts } from "@/components/checkout/receipt-amounts";
import type { Totals } from "@/components/checkout/submit";

type ReceiptLine = { item_label?: string; lot?: { bought: number; free: number } | null; line_tva?: string | null; public_item_key: string; variant_axes: Record<string, string>; quantity: number; priced?: boolean; unit_amount?: string | null; tax_basis_or_status?: string | null; line_total?: string | null };
export type ReceiptData = {
  lines?: ReceiptLine[]; total_amount?: string | null; created_at_utc?: string; catalogue_sequence?: number | null;
  /** Montants et livraison FIGÉS à l'envoi (demandes avec coordonnées) ; absents d'un ancien reçu. */
  amounts?: Totals | null; delivery?: { option: string; label: string; amount_ht: string; amount_tva: string } | null;
};

/** Données figées renvoyées par le serveur, communes à l'envoi et à la consultation. Aucun total recalculé. */
export function ReceiptDetails({ receipt, isOrder, hideTotal = false }: { receipt: ReceiptData; isOrder: boolean; hideTotal?: boolean }) {
  // `hideTotal` (nom d'origine du réglage) : quand les totaux toutes taxes sont affichés au-dessus, ce total-ci est dit « des lignes » pour ne jamais se lire comme le total à payer.
  const lines = receipt.lines ?? [];
  const bases = lines.filter((l) => l.unit_amount).map((l) => l.tax_basis_or_status);
  const common = uniformBasis(bases);
  const anyPack = lines.some((l) => lotValue(l.variant_axes) !== null); // conditionnement : montant de l'article entier, pas un prix unitaire
  // Reçu relu (/recu) : les totaux figés, comme à la confirmation (qui les affiche au-dessus : `hideTotal`). Ancien reçu sans montants : rien d'inventé.
  const amounts = !hideTotal && receipt.amounts ? receipt.amounts : null;
  // Q18-047 : le produit d'abord, au nom figé dans le reçu à la demande (`item_label`, qui porte déjà la variante), la référence dessous.
  // Un ancien reçu sans nom figé le dit et garde sa variante à côté de la référence : rien d'inventé.
  const variantText = (l: ReceiptLine): string =>
    Object.entries(l.variant_axes).filter(([, v]) => v !== "" && v !== NO_AXIS_VALUE).map(([k, v]) => `${axisValue(k.replace(/_/g, " "))} : ${axisValue(v)}`).join(" · ");
  return (
    <div className="min-w-0 space-y-3" data-testid="receipt-details">
      {receipt.created_at_utc && (
        <p className="text-sm text-ink-2">Reçue le <time dateTime={receipt.created_at_utc}>{parisDate(receipt.created_at_utc)}</time>.</p>
      )}
      <div role="region" aria-label="Lignes enregistrées, tableau défilant" tabIndex={0} className="relative max-w-full overflow-x-auto">
        <table className="tabular w-full text-sm">
          <caption className="sr-only">Articles de votre demande</caption>
          <thead>
            <tr className="border-b border-line-strong text-left text-xs text-ink-3">
              <th scope="col" className="py-2 pr-2 font-medium">Produit</th>
              <th scope="col" className="py-2 pr-2 text-right font-medium">Quantité</th>
              <th scope="col" className="py-2 pr-2 text-right font-medium">{anyPack ? "Prix" : "Prix unitaire"}</th>
              {isOrder && <th scope="col" className="py-2 text-right font-medium">Total ligne</th>}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={`${l.public_item_key}${JSON.stringify(l.variant_axes)}`} className="h-[34px] border-b border-line" data-testid="receipt-line">
                <td className="py-1 pr-2" data-key={l.public_item_key}>
                  {l.item_label ? <span className="block font-medium" data-testid="receipt-item-name">{l.item_label}</span> : <span className="block text-ink-2">Désignation non enregistrée</span>}
                  <span className="block text-xs text-ink-3">Réf. <span className="font-mono">{shortRef(l.public_item_key)}</span>{!l.item_label && variantText(l) && ` · ${variantText(l)}`}</span>
                  {l.lot && <span className="block text-xs font-medium" data-testid="receipt-lot">{lotText(l.lot)}</span>}
                </td>
                <td className="py-1 pr-2 text-right">{l.quantity}</td>
                <td className="py-1 pr-2 text-right">{l.unit_amount ? (common.uniform ? money(l.unit_amount) : price(l.unit_amount, l.tax_basis_or_status)) : "sans prix (à chiffrer)"}</td>
                {isOrder && <td className="py-1 text-right">{l.line_total ? (common.uniform ? money(l.line_total) : price(l.line_total, l.tax_basis_or_status)) : "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {receipt.total_amount ? (
        <p className="text-right font-semibold" data-testid="receipt-total">
          Total des articles {money(receipt.total_amount)} {totalBasisLabel(bases) || (bases.length > 0 ? "(base non précisée)" : "")}
        </p>
      ) : <p className="text-sm text-ink-2">Le montant de cette demande sera précisé sur le devis.</p>}
      {amounts && <div className="text-right"><ReceiptAmounts amounts={amounts} delivery={receipt.delivery} lines={lines} totalAmount={receipt.total_amount} /></div>}
    </div>
  );
}
