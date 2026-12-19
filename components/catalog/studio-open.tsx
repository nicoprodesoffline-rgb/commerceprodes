"use client";

/**
 * Ouverture du studio F (spec 01 UX-C06) depuis une carte ou une ligne d'index. Hors d'une zone de studio, ou sans script, ou avec Ctrl / Cmd / Maj
 * (nouvel onglet), c'est un vrai lien vers la fiche. Dans une zone, le clic ouvre l'aperçu ; `aria-expanded` dit quelle carte est ouverte (état « selected »).
 * Fichier léger (ni panier ni réseau) : les cartes restent rendues au serveur.
 */
import Link from "next/link";
import { createContext, useContext, type MouseEvent, type ReactNode } from "react";

export type StudioTarget = { slug: string; name: string; category: string | null };
export type StudioCtx = { current: StudioTarget | null; open: (t: StudioTarget, opener: HTMLElement | null) => void };
export const StudioContext = createContext<StudioCtx | null>(null);

export function StudioOpen({ target, className, label, children }: { target: StudioTarget; className: string; label?: string; children: ReactNode }) {
  const ctx = useContext(StudioContext);
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!ctx || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    ctx.open(target, e.currentTarget);
  };
  return (
    <Link href={`/famille/${target.slug}`} className={className} onClick={onClick} aria-label={label} data-studio-open={target.slug}
      {...(ctx ? { "aria-expanded": ctx.current?.slug === target.slug, ...(ctx.current?.slug === target.slug ? { "aria-controls": "studio-panel" } : {}) } : {})}>
      {children}
    </Link>
  );
}
