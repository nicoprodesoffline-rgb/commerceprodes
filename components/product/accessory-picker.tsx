"use client";

/**
 * Bloc des accessoires de la fiche (décision de l'Owner, DA5 du 03/12 ; remplace la règle de la 110e série) : sous la quantité du produit, une ligne par
 * accessoire (case, vignette, nom, référence, prix, quantité). La quantité reste grisée tant que la case est vide ; cochée, elle vaut le minimum de commande de
 * l'accessoire, et « − » ne descend pas en dessous. Quatre accessoires au plus, puis « Voir les N accessoires ». Le prix affiché est celui du serveur : l'aperçu de la ligne cochée, sinon le premier
 * palier publié ; le navigateur n'en calcule aucun.
 */
import { useState } from "react";
import { MAX_QUANTITY } from "@/components/cart/cart-provider";
import type { PriceGridRow } from "@/components/product/price-grid";
import { MediaImage } from "@/components/site/media-image";
import { price } from "@/components/site/format";
import { shortRef } from "@/lib/site-catalog/short-ref";
import type { PreviewLineJson } from "@/lib/site-business/client-types";

export type AccessoryRow = { key: string; name: string; image_sha256: string | null; rows: PriceGridRow[] };

const SHOWN = 4;

/** Le prix du premier palier publié de l'accessoire (celui de son minimum de commande), sinon rien. */
export function firstTierPrice(rows: readonly PriceGridRow[]): string | null {
  const priced = rows.filter((r) => r.selected && r.unit_amount).sort((a, b) => a.tier_quantity - b.tier_quantity)[0];
  return priced?.unit_amount ? price(priced.unit_amount, priced.tax_basis_or_status) : null;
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
  /** L'aperçu serveur de la ligne cochée, quand il répond à la saisie courante. */
  lineOf: (key: string) => PreviewLineJson | null;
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
          const quantity = on && /^\d{1,7}$/.test(raw) ? Number(raw) : null;
          const line = on ? lineOf(a.key) : null;
          const unit = line?.accepted && line.selection ? price(line.selection.unit_amount, line.selection.tax_basis_or_status) : firstTierPrice(a.rows);
          const boxId = `acc-${a.key}`;
          const minimum = minimumOf(a.key);
          return (
            <li key={a.key} className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-2 sm:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto]" data-testid="accessory-row" data-key={a.key}>
              <input id={boxId} type="checkbox" checked={on} onChange={(e) => onPick(a.key, e.target.checked)} className="h-5 w-5 accent-[color:var(--color-ink,#1a1a1a)]" />
              <MediaImage sha256={a.image_sha256} alt="" width={80} className="h-10 w-10 shrink-0 overflow-hidden border border-line bg-white object-contain [&>span]:hidden" />
              <label htmlFor={boxId} className="min-w-0 cursor-pointer text-sm">
                <span className="block font-medium text-ink">{a.name}</span>
                <span className="block text-xs text-ink-3">Réf. {shortRef(a.key)}</span>
              </label>
              <p className="tabular col-start-3 text-sm sm:col-start-auto sm:text-right" data-testid="accessory-price">{unit ?? "Sur devis"}</p>
              <div className="col-start-3 flex sm:col-start-auto" role="group" aria-label={`Quantité de ${a.name}`}>
                <button type="button" disabled={!on} aria-label={`Diminuer la quantité de ${a.name}`} onClick={() => onQuantity(a.key, String(Math.max(minimum, (quantity ?? minimum + 1) - 1)))} className="h-[36px] w-[36px] rounded-l-[9px] border border-line-strong bg-white disabled:cursor-not-allowed disabled:opacity-40">−</button>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  disabled={!on}
                  value={on ? raw : String(minimum)}
                  aria-label={`Quantité de ${a.name}`}
                  aria-invalid={on && (quantity === null || quantity < minimum) ? true : undefined}
                  aria-describedby={on && (quantity === null || quantity < minimum) ? `${boxId}-min` : undefined}
                  onChange={(e) => onQuantity(a.key, e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
                  className="tabular h-[36px] w-14 border-y border-line-strong bg-white px-1 text-center text-sm disabled:cursor-not-allowed disabled:opacity-40"
                />
                <button type="button" disabled={!on} aria-label={`Augmenter la quantité de ${a.name}`} onClick={() => onQuantity(a.key, String(Math.min(MAX_QUANTITY, (quantity ?? 0) + 1)))} className="h-[36px] w-[36px] rounded-r-[9px] border border-line-strong bg-white disabled:cursor-not-allowed disabled:opacity-40">+</button>
              </div>
              {on && (quantity === null || quantity < minimum) && (
                <p id={`${boxId}-min`} className="col-span-full text-xs text-signal sm:text-right" data-testid="accessory-minimum">Quantité minimale : {minimum}</p>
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
