/**
 * Paliers SELL de la variante choisie : CHAQUE ligne est la sélection C0 `selectPrice` d'un palier publié à
 * l'instant serveur (`priceRows`, lib/site-catalog/view.ts, revue A2 F-04), ou le code C0 qui l'empêche.
 * Aucun calcul, aucun test local de date ou de quantité. `selectedRateId` = fenêtre retenue par le SERVEUR pour la
 * quantité saisie (aperçu), jamais déduite localement ; sa ligne est gris neutre avec un trait encre, jamais rouge (V5, 02 §9.1). Attributs `data-rate-id` / `data-tier` / `data-unavailable`
 * conservés (tests A2).
 */
import { basisLabel, money } from "@/components/site/format";
import { tierQuantity } from "@/lib/site-catalog/tier-text";

export type PriceGridRow = {
  tier_quantity: number;
  selected: boolean;
  error_codes: string[];
  rate_id: string | null;
  unit_amount: string | null;
  currency: string | null;
  tax_basis_or_status: string | null;
  quantity_min: number;
  quantity_max: number | null;
  /** Dates de la fenêtre (`priceRows`) : jamais publiées ni affichées ; la projection de la fiche et de la lecture E7 les retire. */
  validity_label?: string | null;
  /** Promotion (paquet B) : la nature de la fenêtre retenue, le prix barré fourni par le Calculateur (jamais calculé) et l'économie par lot qui en découle. */
  promo?: boolean;
  reference_amount?: string | null;
  economy?: string | null;
};

/** `pack` : l'Item est un conditionnement (lot, X+Y) : le montant est celui de l'article entier, la colonne ne s'appelle pas « Prix unitaire ». `showBasis` : chaque ligne porte sa base fiscale (défaut) ; faux = la base est dite UNE fois par le bandeau de la fiche (`BasisNotice`, friction 14). */
export function PriceGrid({ rows, selectedRateId, caption = "Prix selon la quantité", showBasis = true, pack = false, lot = null }: { rows: PriceGridRow[]; selectedRateId?: string | null; caption?: string; showBasis?: boolean; pack?: boolean; lot?: string | null }) {
  if (!rows.some((r) => r.selected)) {
    // « Prix sur devis » : l'étiquette près du prix et la phrase du bloc d'achat le disent déjà ; pas de troisième formulation ici.
    if (rows.length > 0 && rows.every((r) => r.error_codes.includes("QUOTE_ONLY"))) return null;
    return (
      <p className="border border-line bg-surface p-4 text-sm text-ink-2" data-testid="price-unavailable">
        <strong className="font-semibold text-ink">Prix sur demande :</strong> ajoutez ce produit à votre demande de devis.
      </p>
    );
  }
  return (
    <div className="min-w-0">
      <table className="tabular w-full border-collapse text-sm">
        <caption className="mb-2 text-left text-[13px] font-semibold">{caption}</caption>
        <thead>
          <tr className="border-b border-line-strong text-left text-xs text-ink-2">
            <th scope="col" className="py-3 pr-3 font-medium">Quantité</th>
            <th scope="col" className="py-3 text-right font-medium">{pack ? "Prix" : "Prix unitaire"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const current = r.selected && r.rate_id !== null && r.rate_id === selectedRateId;
            return r.selected ? (
              <tr
                key={`t${r.tier_quantity}`}
                data-rate-id={r.rate_id ?? undefined}
                data-tier={r.tier_quantity}
                aria-current={current ? "true" : undefined}
                className={`border-b border-line ${current ? "bg-[#eaeae8] shadow-[inset_2px_0_#404144]" : ""}`}
              >
                {/* L3 (maquette V5 .tier-table) : lignes compactes, « Quantité choisie » en petit sur la ligne. L'en-tête de colonnes reste (arbitrage de l'Owner). */}
                <td className="py-2 pr-2.5 pl-2.5 text-xs leading-snug">
                  {tierQuantity(r.quantity_min, r.quantity_max, lot)}
                  {/* Une espace avant la mention (lue d'un seul tenant sinon) ; elle compte dans les 7 px de la maquette. */}
                  {current && <>{" "}<span className="ml-1 text-[10px] font-medium text-[#454648]">Quantité choisie</span></>}
                  {r.economy && <span className="mt-1 block text-xs font-medium text-signal" data-testid="economy">Vous économisez {money(r.economy)}{pack ? " par lot" : ""}</span>}
                </td>
                <td className="py-2 pr-2.5 text-right font-semibold leading-snug">
                  {r.reference_amount && <s className="mr-2 font-normal text-ink-3" data-testid="reference-price">{money(r.reference_amount)}</s>}
                  {money(r.unit_amount ?? "")}{showBasis && <> <span>{basisLabel(r.tax_basis_or_status)}</span></>}
                </td>
              </tr>
            ) : (
              <tr key={`t${r.tier_quantity}`} data-tier={r.tier_quantity} data-unavailable={r.error_codes.join(",")} className="border-b border-line">
                <td className="py-2 pr-2.5 pl-2.5 text-xs leading-snug">{tierQuantity(r.quantity_min, r.quantity_max, lot)}</td>
                <td className="py-2 pr-2.5 text-right leading-snug text-ink-2">{r.error_codes.includes("QUOTE_ONLY") ? "Prix sur devis" : "Prix sur demande"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
