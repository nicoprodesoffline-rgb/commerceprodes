"use client";

/**
 * Bloc des accessoires de la fiche (décision de l'Owner, DA5 du 03/12 ; remplace la règle de la 110e série) : sous la quantité du produit, une ligne par
 * accessoire (case, vignette, nom, référence, prix, quantité). La quantité reste grisée tant que la case est vide ; cochée, elle vaut le minimum de commande de
 * l'accessoire, et « − » ne descend pas en dessous. Quatre accessoires au plus, puis « Voir les N accessoires ». Le prix affiché est celui du serveur ; le navigateur n'en calcule aucun
 * (V5, 02 UX-C10) : case vide, le palier publié du minimum de commande ; case cochée, l'aperçu de la ligne à SA quantité (« Vérification… » en attente, « Non vérifiable » en
 * panne, l'état refusé sinon), jamais le palier du minimum à sa place. Le total de ligne n'est écrit que confirmé par le serveur. Une saisie non entière est signalée, jamais
 * transformée (B05).
 */
import { useState } from "react";
import { MAX_QUANTITY } from "@/components/cart/cart-provider";
import type { PriceGridRow } from "@/components/product/price-grid";
import { minimumQuantity, quantityMessage, readQuantity } from "@/components/product/minimum-quantity";
import { codesMessage } from "@/components/site/codes";
import { MediaImage } from "@/components/site/media-image";
import { price } from "@/components/site/format";
import { shortRef } from "@/lib/site-catalog/short-ref";
import type { PreviewLineJson } from "@/lib/site-business/client-types";

export type AccessoryRow = { key: string; name: string; image_sha256: string | null; rows: PriceGridRow[] };

/** L'aperçu serveur d'un accessoire coché à une quantité valide : en attente, en panne (réseau, 503, réponse illisible), ou la ligne renvoyée. */
export type AccessoryQuote = { state: "pending" } | { state: "failed" } | { state: "line"; line: PreviewLineJson };

const SHOWN = 4;

/** Le prix publié du palier du minimum de commande de l'accessoire, sinon rien : un palier plus haut n'est pas le prix du minimum. */
export function firstTierPrice(rows: readonly PriceGridRow[]): string | null {
  const minimum = minimumQuantity(rows);
  const at = rows.find((r) => r.tier_quantity === minimum);
  return at?.selected && at.unit_amount ? price(at.unit_amount, at.tax_basis_or_status) : null;
}

/** Une ligne non chiffrée : « Sur devis » (fenêtre `rq-`), « Prix non disponible » (aucun prix publié, maintenant ou jamais), sinon le motif du serveur. */
function unpricedText(codes: readonly string[]): string {
  if (codes.length === 0) return "Prix non disponible";
  if (codes.length === 1 && codes[0] === "QUOTE_ONLY") return "Sur devis";
  if (codes.length === 1 && codes[0] === "PRICE_WINDOW_UNAVAILABLE") return "Prix non disponible";
  return codesMessage(codes);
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
}: {
  accessories: readonly AccessoryRow[];
  /** Les accessoires cochés et leur quantité saisie. */
  picked: Readonly<Record<string, string>>;
  onPick: (key: string, checked: boolean) => void;
  onQuantity: (key: string, raw: string) => void;
  /** L'aperçu serveur de la ligne cochée à une quantité valide (`null` : en attente). */
  lineOf: (key: string) => AccessoryQuote | null;
  minimumOf: (key: string) => number;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? accessories : accessories.slice(0, SHOWN);
  return (
    <section aria-labelledby="accessoires-h" className="rounded-[9px] border border-line-strong p-4" data-testid="accessory-picker">
      <h2 id="accessoires-h" className="mb-3 text-sm font-semibold">Des accessoires sont également disponibles pour ce produit</h2>
      <ul className="divide-y divide-line">
        {shown.map((a) => {
          const raw = picked[a.key];
          const on = raw !== undefined;
          const boxId = `acc-${a.key}`;
          const minimum = minimumOf(a.key);
          const verdict = on ? readQuantity(raw, minimum, MAX_QUANTITY) : null;
          const quantity = verdict?.ok ? verdict.quantity : null;
          const valid = quantity !== null;
          const amounts = accessoryAmounts(a.rows, on, valid, on && valid ? lineOf(a.key) : null);
          return (
            <li key={a.key} className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-2 sm:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto_auto]" data-testid="accessory-row" data-key={a.key}>
              <input id={boxId} type="checkbox" checked={on} onChange={(e) => onPick(a.key, e.target.checked)} className="h-5 w-5 accent-[color:var(--color-ink,#1a1a1a)]" />
              <MediaImage sha256={a.image_sha256} alt="" width={80} className="h-10 w-10 shrink-0 overflow-hidden border border-line bg-white object-contain [&>span]:hidden" />
              <label htmlFor={boxId} className="min-w-0 cursor-pointer text-sm">
                <span className="block font-medium text-ink">{a.name}</span>
                <span className="block text-xs text-ink-3">Réf. {shortRef(a.key)}</span>
              </label>
              <p className="tabular col-start-3 text-sm sm:col-start-auto sm:text-right" data-testid="accessory-price" data-codes={amounts.codes}>{amounts.unit}</p>
              <div className="col-start-3 flex sm:col-start-auto" role="group" aria-label={`Quantité de ${a.name}`}>
                <button type="button" disabled={!on} aria-label={`Diminuer la quantité de ${a.name}`} onClick={() => onQuantity(a.key, String(Math.max(minimum, (quantity ?? minimum + 1) - 1)))} className="h-[36px] w-[36px] rounded-l-[9px] border border-line-strong bg-white disabled:cursor-not-allowed disabled:opacity-40">−</button>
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
                  className="tabular h-[36px] w-14 border-y border-line-strong bg-white px-1 text-center text-sm disabled:cursor-not-allowed disabled:opacity-40"
                />
                <button type="button" disabled={!on} aria-label={`Augmenter la quantité de ${a.name}`} onClick={() => onQuantity(a.key, String(quantity === null ? minimum : Math.min(MAX_QUANTITY, quantity + 1)))} className="h-[36px] w-[36px] rounded-r-[9px] border border-line-strong bg-white disabled:cursor-not-allowed disabled:opacity-40">+</button>
              </div>
              <p className="tabular col-start-3 text-sm font-medium sm:col-start-auto sm:min-w-[6rem] sm:text-right" data-testid="accessory-total">{amounts.total ?? "—"}</p>
              {on && !valid && (
                <p id={`${boxId}-min`} className="col-span-full text-xs text-signal sm:text-right" data-testid="accessory-minimum">
                  {verdict && !verdict.ok ? quantityMessage(verdict.reason, minimum) : null}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {accessories.length > SHOWN && !all && (
        <button type="button" onClick={() => setAll(true)} className="mt-2 inline-flex min-h-[44px] items-center text-sm font-medium underline" data-testid="accessory-all">
          Voir les {accessories.length} accessoires
        </button>
      )}
    </section>
  );
}
