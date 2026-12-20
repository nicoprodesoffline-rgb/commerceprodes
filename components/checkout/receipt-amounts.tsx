import { money } from "@/components/site/format";
import type { Totals } from "@/components/checkout/submit";

type Delivery = { option: string; label: string; amount_ht: string; amount_tva: string };
type Line = { priced?: boolean; unit_amount?: string | null; tax_basis_or_status?: string | null };

/**
 * Les totaux d'une demande, recopiés des montants FIGÉS du reçu (`amounts`, `delivery`), jamais recalculés : les mêmes à la confirmation
 * et au reçu relu (/recu). Même règle que le panier (décision EC, 13/12) : une ligne chiffrée dont la base n'est pas déclarée HT → ni TVA ni TTC (DF-0580).
 */
export function ReceiptAmounts({ amounts, delivery, lines }: { amounts: Totals; delivery: Delivery | null | undefined; lines: readonly Line[]; totalAmount?: string | null }) {
  const pricedLines = lines.filter((l) => l.priced !== false && !!l.unit_amount);
  const unqualified = pricedLines.some((l) => l.tax_basis_or_status !== "HT");
  // Aucune ligne chiffrée (demande entièrement sur devis) : aucun total, jamais « 0,00 € » ; la livraison reste dite (revue QA, P2).
  // Base non précisée : le total des articles est déjà dit par le détail des lignes, il n'est pas répété ici (revue QA, P3).
  return (
    <>
      {pricedLines.length === 0 ? null : unqualified ? (
        <div className="mt-1 text-sm" data-testid="receipt-amounts-unqualified">
          <p className="text-ink-2">Certains prix ne précisent pas s&apos;ils sont hors taxes : la TVA et le total toutes taxes comprises ne sont pas affichés ici. Ils vous seront confirmés.{amounts.excludes_quote_lines ? " Les lignes sur devis ne sont pas comptées." : ""}</p>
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
