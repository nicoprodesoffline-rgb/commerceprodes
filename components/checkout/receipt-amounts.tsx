import { money } from "@/components/site/format";
import type { Totals } from "@/components/checkout/submit";

type Delivery = { option: string; label: string; amount_ht: string; amount_tva: string };
type Line = { priced?: boolean; unit_amount?: string | null; tax_basis_or_status?: string | null };

/**
 * Les totaux d'une demande, recopiés des montants FIGÉS du reçu (`amounts`, `delivery`), jamais recalculés : les mêmes à la confirmation
 * et au reçu relu (/recu). Même règle que le panier (décision EC, 13/12) : une ligne chiffrée dont la base n'est pas déclarée HT → ni TVA ni TTC (DF-0580).
 */
export function ReceiptAmounts({ amounts, delivery, lines, totalAmount }: { amounts: Totals; delivery: Delivery | null | undefined; lines: readonly Line[]; totalAmount: string | null | undefined }) {
  const unqualified = lines.some((l) => l.priced !== false && !!l.unit_amount && l.tax_basis_or_status !== "HT");
  return (
    <>
      {unqualified ? (
        <div className="mt-1 text-sm" data-testid="receipt-amounts-unqualified">
          {totalAmount && <p>Total des lignes {money(totalAmount)} (base non précisée){amounts.excludes_quote_lines ? " (hors lignes sur devis)" : ""}</p>}
          <p className="text-ink-2">Certains prix ne précisent pas s&apos;ils sont hors taxes : la TVA et le total toutes taxes comprises ne sont pas affichés ici. Ils vous seront confirmés.</p>
        </div>
      ) : (
        <p className="mt-1 text-sm" data-testid="receipt-amounts">
          Total hors taxes {money(amounts.total_ht)} · TVA {money(amounts.total_tva)} · <strong>Total TTC {money(amounts.total_ttc)}</strong>
          {amounts.excludes_quote_lines ? " (hors lignes sur devis)" : ""}
        </p>
      )}
      {delivery && delivery.option === "rendez_vous" && <p className="mt-1 text-sm" data-testid="receipt-delivery">{delivery.label} : {money(delivery.amount_ht)} HT.</p>}
    </>
  );
}
