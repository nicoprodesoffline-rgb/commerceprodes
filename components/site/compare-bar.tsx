"use client";

import Link from "next/link";
import { KEYS, LIMITS, clearList, removeCompareSlot, useCompareSlots } from "@/components/site/local-list";
import { MediaImage } from "@/components/site/media-image";
import { useFamilies } from "@/components/site/use-families";

/**
 * Barre fixe du comparateur (T-T11) : visible dès qu'une famille est sélectionnée ; au-dessus de la barre mobile basse. Elle compte les CONFIGURATIONS
 * (familles et copies, V5 02 UX-C13) : jamais « N produits » quand deux colonnes sont deux variantes du même produit. Une miniature par configuration (V5 :
 * 52 px, 33 px sur mobile), image de la famille relue au serveur, case neutre sinon ; son « × » retire cette configuration seulement.
 */
export function CompareBar() {
  const slots = useCompareSlots();
  const slugs = [...new Set(slots.map((s) => s.slug))];
  const read = useFamilies(slugs);
  if (slots.length === 0) return null;
  const n = slots.length;
  const families = slugs.length;
  const what = families === n ? `${n} produits à comparer` : `${n} configurations à comparer (${families} produit${families > 1 ? "s" : ""})`;
  const known = read.status === "ready" ? new Map(read.families.map((f) => [f.slug, f])) : new Map();
  return (
    <div role="region" aria-label="Comparateur" className="fixed inset-x-0 bottom-14 z-30 border-t border-line bg-white px-4 py-2 shadow-lg md:bottom-0 print:hidden" data-testid="compare-bar">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-x-[15px] gap-y-1.5">
        <ul className="flex items-center gap-[7px] pt-1.5 md:gap-2.5" aria-label="Configurations à comparer">
          {slots.map((slot) => {
            const family = known.get(slot.slug);
            const siblings = slots.filter((s) => s.slug === slot.slug);
            const rank = siblings.length > 1 ? ` (configuration ${siblings.indexOf(slot) + 1})` : "";
            return (
              <li key={slot.id} className="relative h-[33px] w-[33px] shrink-0 border border-line md:h-[52px] md:w-[52px]" title={family ? `${family.name}${rank}` : undefined} data-testid="compare-mini" data-slot={slot.id}>
                <MediaImage sha256={family?.imageSha ?? null} alt="" width={160} className="grid h-full w-full place-items-center bg-[#f3f3f3] object-contain [&>span]:hidden" />
                <button
                  type="button"
                  onClick={() => removeCompareSlot(slot.id)}
                  aria-label={family ? `Retirer ${family.name}${rank} du comparateur` : "Retirer ce produit du comparateur"}
                  className="absolute -right-2.5 -top-2.5 grid h-6 w-6 place-items-center pointer-coarse:-right-5 pointer-coarse:-top-5 pointer-coarse:h-11 pointer-coarse:w-11"
                >
                  <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full border border-line bg-white text-sm leading-none text-ink hover:border-ink-3">×</span>
                </button>
              </li>
            );
          })}
        </ul>
        <p role="status" className="text-[11px] md:text-sm">
          {n === 1 ? "Ajoutez au moins un autre produit pour comparer." : what}
          {n >= LIMITS[KEYS.compare] ? <span className="text-ink-3"> (maximum atteint)</span> : null}
        </p>
        <div className="ml-auto flex gap-2">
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
