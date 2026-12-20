"use client";

/**
 * Tableau « Accessoires compatibles » de la fiche (V5, 02 UX-C10, correctif Owner du 13/12 ; DA5 du 03/12) : TOUS les accessoires publiés, cinq colonnes (choix,
 * accessoire, prix unitaire, quantité, total ligne). La quantité reste grisée tant que la case est vide ; cochée, elle vaut le minimum de commande de
 * l'accessoire, et « − » ne descend pas en dessous. Le prix affiché est celui du serveur ; le navigateur n'en calcule aucun
 * (V5, 02 UX-C10) : case vide, le palier publié du minimum de commande ; case cochée, l'aperçu de la ligne à SA quantité (« Vérification… » en attente, « Non vérifiable » en
 * panne, l'état refusé sinon), jamais le palier du minimum à sa place. Le total de ligne n'est écrit que confirmé par le serveur. Une saisie non entière est signalée, jamais
 * transformée (B05).
 */
import { MAX_QUANTITY } from "@/components/cart/cart-provider";
import type { PriceGridRow } from "@/components/product/price-grid";
import { minimumQuantity, quantityMessage, readQuantity } from "@/components/product/minimum-quantity";
import { codesMessage } from "@/components/site/codes";
import { MediaImage } from "@/components/site/media-image";
import { price, unpricedLabel } from "@/components/site/format";
import { shortRef } from "@/lib/site-catalog/short-ref";
import type { PreviewLineJson } from "@/lib/site-business/client-types";
import { COMMERCIAL_STATE_LABEL, type CommercialState } from "@/lib/site-catalog/commercial-state";

/** `state` (lot E2, Q4 d'EC du 18/12) : « sur demande » ou « temporairement indisponible » — la case est grisée et la mention remplace le prix. */
export type AccessoryRow = { key: string; name: string; image_sha256: string | null; rows: PriceGridRow[]; state?: CommercialState };

/** L'aperçu serveur d'un accessoire coché à une quantité valide : en attente, en panne (réseau, 503, réponse illisible), ou la ligne renvoyée. */
export type AccessoryQuote = { state: "pending" } | { state: "failed" } | { state: "line"; line: PreviewLineJson };

/** Le prix publié du palier du minimum de commande de l'accessoire, sinon rien : un palier plus haut n'est pas le prix du minimum. */
export function firstTierPrice(rows: readonly PriceGridRow[]): string | null {
  const minimum = minimumQuantity(rows);
  const at = rows.find((r) => r.tier_quantity === minimum);
  return at?.selected && at.unit_amount ? price(at.unit_amount, at.tax_basis_or_status) : null;
}

/** Une ligne non chiffrée : « Sur devis », « Prix non disponible » (`unpricedLabel`), sinon le motif du serveur. */
function unpricedText(codes: readonly string[]): string {
  return unpricedLabel(codes) ?? codesMessage(codes);
}

/** Le prix unitaire et le total de ligne d'un accessoire, et les codes qui les expliquent. `quote` : l'aperçu de la ligne cochée à une quantité valide. */
function accessoryAmounts(rows: readonly PriceGridRow[], on: boolean, valid: boolean, quote: AccessoryQuote | null): { unit: string; total: string | null; codes?: string } {
  if (!on) {
    const at = rows.find((r) => r.tier_quantity === minimumQuantity(rows));
    return { unit: firstTierPrice(rows) ?? unpricedText(at?.error_codes ?? []), total: null };
  }
  if (!valid) return { unit: "—", total: null };
  if (quote === null || quote.state === "pending") return { unit: "Vérification…", total: null };
  if (quote.state === "failed") return { unit: "Non vérifiable", total: null };
  const { line } = quote;
  if (line.accepted && line.selection) {
    return { unit: price(line.selection.unit_amount, line.selection.tax_basis_or_status), total: line.line_total ? price(line.line_total, line.selection.tax_basis_or_status) : null };
  }
  return { unit: unpricedText(line.error_codes), total: null, codes: line.error_codes.join(" ") };
}

export function AccessoryPicker({
  accessories,
  picked,
  onPick,
  onQuantity,
  lineOf,
  minimumOf,
  apercu,
}: {
  accessories: readonly AccessoryRow[];
  /** Les accessoires cochés et leur quantité saisie. */
  picked: Readonly<Record<string, string>>;
  onPick: (key: string, checked: boolean) => void;
  onQuantity: (key: string, raw: string) => void;
  /** L'aperçu serveur de la ligne cochée à une quantité valide (`null` : en attente). */
  lineOf: (key: string) => AccessoryQuote | null;
  minimumOf: (key: string) => number;
  /** Q18-062 : produit non créé. La liste des accessoires seule : ni case, ni prix, ni quantité, ni référence. */
  apercu?: { mediaBase: string } | undefined;
}) {
  if (apercu) {
    return (
      <ul className="border-t border-[#dedfe1] text-[13px]" data-testid="accessory-preview-list">
        {accessories.map((a) => (
          <li key={a.key} className="flex min-w-0 items-center gap-3 border-b border-[#dedfe1] px-2.5 py-3" data-testid="accessory-row">
            <MediaImage sha256={a.image_sha256} alt="" base={apercu.mediaBase} className="grid h-14 w-[60px] shrink-0 place-items-center overflow-hidden bg-[#f4f4f5] object-contain [&>span]:hidden" />
            {/* L'état sous le nom : à côté, au téléphone, il était coupé au milieu du mot (relecture ATELIER à 390 px). */}
            <div className="min-w-0 flex-1">
              <b className="block text-ink [overflow-wrap:anywhere]">{a.name}</b>
              {a.state && <span className="mt-[3px] block text-ink-2 [overflow-wrap:normal]" data-testid="accessory-state">{COMMERCIAL_STATE_LABEL[a.state]}</span>}
            </div>
          </li>
        ))}
      </ul>
    );
  }
  const head = "border-b border-[#dedfe1] px-2.5 py-2.5 text-left text-xs font-[550] text-ink-2";
  const cell = "border-b border-[#dedfe1] px-2.5 py-3 align-middle";
  return (
    // Mobile : largeur interne de 700 px en défilement local, aucune colonne perdue (02 UX-C10).
    <div className="max-w-full overflow-x-auto" data-testid="accessory-table-wrap">
      <table className="w-full table-fixed border-collapse text-[13px] max-md:min-w-[700px]">
        <thead>
          <tr>
            <th scope="col" className={`${head} w-[60px]`}>Choix</th>
            <th scope="col" className={head}>Accessoire</th>
            <th scope="col" className={`${head} w-[150px] text-right`}>Prix unitaire</th>
            <th scope="col" className={`${head} w-[175px]`}>Quantité</th>
            <th scope="col" className={`${head} w-[135px] text-right`}>Total ligne</th>
          </tr>
        </thead>
        <tbody>
          {accessories.map((a) => {
            const raw = picked[a.key];
            const on = raw !== undefined;
            const boxId = `acc-${a.key}`;
            const minimum = minimumOf(a.key);
            const verdict = on ? readQuantity(raw, minimum, MAX_QUANTITY) : null;
            const quantity = verdict?.ok ? verdict.quantity : null;
            const valid = quantity !== null;
            const stateLabel = a.state ? COMMERCIAL_STATE_LABEL[a.state] : null;
            const amounts = stateLabel !== null ? { unit: stateLabel, total: null, codes: a.state } : accessoryAmounts(a.rows, on, valid, on && valid ? lineOf(a.key) : null);
            return (
              <tr key={a.key} data-testid="accessory-row" data-key={a.key}>
                <td className={cell}>
                  <input id={boxId} type="checkbox" checked={on && stateLabel === null} disabled={stateLabel !== null} onChange={(e) => onPick(a.key, e.target.checked)} className="h-[18px] w-[18px] accent-[color:var(--color-ink,#202124)]" />
                </td>
                <td className={cell}>
                  {/* Au téléphone (relecture QA rc.3), la colonne du nom est étroite : une vignette un peu plus petite évite de couper « personnalisée » en plein mot. */}
                  <div className="flex min-w-0 items-center gap-3 max-md:gap-2">
                    <MediaImage sha256={a.image_sha256} alt="" width={80} className="grid h-14 w-[60px] shrink-0 max-md:h-11 max-md:w-12 place-items-center overflow-hidden bg-[#f4f4f5] object-contain [&>span]:hidden" />
                    <label htmlFor={boxId} className="min-w-0 cursor-pointer [overflow-wrap:break-word]">
                      <b className="block text-[13px] text-ink">{a.name}</b>
                      <small className="mt-[3px] block text-[11px] text-ink-2">Réf. {shortRef(a.key)}{minimum > 1 ? ` · Minimum : ${minimum}` : ""}</small>
                    </label>
                  </div>
                </td>
                <td className={`${cell} tabular text-right [overflow-wrap:anywhere]`} data-testid="accessory-price" data-codes={amounts.codes}>{amounts.unit}</td>
                <td className={cell}>
                  <div className="flex" role="group" aria-label={`Quantité de ${a.name}`}>
                    <button type="button" disabled={!on} aria-label={`Diminuer la quantité de ${a.name}`} onClick={() => onQuantity(a.key, String(Math.max(minimum, (quantity ?? minimum + 1) - 1)))} className="h-[35px] w-[38px] rounded-l-[2px] border border-line-strong bg-white disabled:cursor-not-allowed disabled:opacity-40">−</button>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      disabled={!on}
                      value={on ? raw : String(minimum)}
                      aria-label={`Quantité de ${a.name}`}
                      aria-invalid={on && !valid ? true : undefined}
                      aria-describedby={on && !valid ? `${boxId}-min` : undefined}
                      onChange={(e) => onQuantity(a.key, e.target.value)}
                      className="tabular h-[35px] w-[52px] border-y border-line-strong bg-white px-1 text-center text-sm disabled:cursor-not-allowed disabled:opacity-40"
                    />
                    <button type="button" disabled={!on} aria-label={`Augmenter la quantité de ${a.name}`} onClick={() => onQuantity(a.key, String(quantity === null ? minimum : Math.min(MAX_QUANTITY, quantity + 1)))} className="h-[35px] w-[38px] rounded-r-[2px] border border-line-strong bg-white disabled:cursor-not-allowed disabled:opacity-40">+</button>
                  </div>
                  {verdict && !verdict.ok && (
                    <p id={`${boxId}-min`} className="mt-1 text-xs text-signal" data-testid="accessory-minimum">{quantityMessage(verdict.reason, minimum)}</p>
                  )}
                </td>
                <td className={`${cell} tabular text-right font-medium [overflow-wrap:anywhere]`} data-testid="accessory-total">{amounts.total ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
