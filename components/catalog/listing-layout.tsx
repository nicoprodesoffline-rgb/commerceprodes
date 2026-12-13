import Link from "next/link";
import type { ReactNode } from "react";

/** Flèche des liens du catalogue V5 (décorative : le texte du lien porte le sens). */
export const ArrowIcon = ({ size = 15 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);

/**
 * Barre des univers d'une liste (spec 01 UX-C05 §5.1) : « Tous les produits », puis les univers PUBLIÉS dans leur ordre (aucune liste figée) ; l'univers
 * courant porte `aria-current`. Défile dans son propre conteneur, jamais la page.
 */
export function CatStrip({ roots, current }: { roots: readonly { key: string; name: string }[]; current: string | null }) {
  if (roots.length === 0) return null;
  return (
    <nav className="cx-catstrip" aria-label="Accès aux univers" data-testid="catstrip">
      <Link href="/recherche" {...(current === null ? { "aria-current": "page" as const } : {})}>Tous les produits</Link>
      {roots.map((r) => <Link key={r.key} href={`/categorie/${r.key}`} {...(current === r.key ? { "aria-current": "true" as const } : {})}>{r.name}</Link>)}
    </nav>
  );
}

/** Sous-catégories d'une rubrique, en liens (une ligne fine chacune). */
export function CategoryChildren({ items }: { items: readonly { key: string; name: string }[] }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label="Sous-catégories" className="category-children" data-testid="category-children">
      {items.map((c) => <Link key={c.key} href={`/categorie/${c.key}`}><span>{c.name}</span><ArrowIcon /></Link>)}
    </nav>
  );
}

/** Mise en page d'une liste : filtres à gauche (séparés par un trait), barre d'outils et résultats à droite. */
export function FilterLayout({ filters, toolbar, children }: { filters: ReactNode; toolbar: ReactNode; children: ReactNode }) {
  return (
    <div className="cx-filter-layout">
      <aside className="sx-filters" aria-label="Filtres">{filters}</aside>
      <div className="min-w-0">
        <div className="cx-tools" data-testid="listing-toolbar">{toolbar}</div>
        {children}
      </div>
    </div>
  );
}
