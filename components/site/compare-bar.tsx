"use client";

import Link from "next/link";
import { KEYS, LIMITS, clearList, useCompareSlots } from "@/components/site/local-list";

/**
 * Barre fixe du comparateur (T-T11) : visible dès qu'une famille est sélectionnée ; au-dessus de la barre mobile basse. Elle compte les CONFIGURATIONS
 * (familles et copies, V5 02 UX-C13) : jamais « N produits » quand deux colonnes sont deux variantes du même produit.
 */
export function CompareBar() {
  const slots = useCompareSlots();
  if (slots.length === 0) return null;
  const n = slots.length;
  const families = new Set(slots.map((s) => s.slug)).size;
  const what = families === n ? `${n} produits à comparer` : `${n} configurations à comparer (${families} produit${families > 1 ? "s" : ""})`;
  return (
    <div role="region" aria-label="Comparateur" className="fixed inset-x-0 bottom-14 z-30 border-t border-line bg-white px-4 py-2 shadow-lg md:bottom-0 print:hidden" data-testid="compare-bar">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm">
          {n === 1 ? "Ajoutez au moins un autre produit pour comparer." : what}
          {n >= LIMITS[KEYS.compare] ? <span className="text-ink-3"> (maximum atteint)</span> : null}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => clearList(KEYS.compare)} className="h-[34px] rounded-[3px] border border-line-strong bg-white px-3 text-sm hover:bg-surface">Vider</button>
          {n >= 2 ? (
            <Link href="/comparer" className="inline-flex h-[34px] items-center rounded-[3px] bg-brand px-4 text-sm font-medium text-white hover:bg-brand-dark">Comparer ({n})</Link>
          ) : (
            <span className="inline-flex h-[34px] items-center rounded-[3px] bg-surface-subtle px-4 text-sm text-ink-3" aria-disabled="true">Comparer</span>
          )}
        </div>
      </div>
    </div>
  );
}
