import Link from "next/link";
import { Fragment, type ReactNode } from "react";

/** Flèche des liens du catalogue V5 (décorative : le texte du lien porte le sens). */
export const ArrowIcon = ({ size = 15 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);

/**
 * Barre des univers d'une liste (spec 01 UX-C05 §5.1) : « Tous les produits », puis les univers PUBLIÉS dans leur ordre (aucune liste figée). `current` :
 * la clé de l'univers courant, "tous" pour la liste de tout le catalogue (/recherche), `null` pour une page qui n'est ni l'un ni l'autre (collections) :
 * alors aucun lien ne se dit courant. Sur mobile seulement, les sous-catégories de la rubrique (`subcategories`) suivent l'univers courant DANS la barre
 * (les « pastilles » de la maquette) : une seule rangée, la grille des sous-catégories étant masquée. Défile dans son propre conteneur, jamais la page.
 */
export function CatStrip({ roots, current, subcategories = [] }: { roots: readonly { key: string; name: string }[]; current: string | "tous" | null; subcategories?: readonly { key: string; name: string }[] }) {
  if (roots.length === 0) return null;
  return (
    <nav className="cx-catstrip" aria-label="Accès aux univers" data-testid="catstrip">
      <Link href="/recherche" {...(current === "tous" ? { "aria-current": "page" as const } : {})}>Tous les produits</Link>
      {roots.map((r) => (
        <Fragment key={r.key}>
          <Link href={`/categorie/${r.key}`} {...(current === r.key ? { "aria-current": "true" as const } : {})}>{r.name}</Link>
          {current === r.key && subcategories.map((c) => <Link key={c.key} href={`/categorie/${c.key}`} className="cx-strip-sub" data-testid="subcategory-pill">{c.name}</Link>)}
        </Fragment>
      ))}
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

/**
 * Mise en page d'une liste : filtres à gauche (séparés par un trait), barre d'outils et résultats à droite. Le panneau porte `cx-live-filters` lui-même,
 * comme la V5 (`<aside class="sx-filters cx-live-filters">`) : sa boîte est la colonne entière, trait et marge compris (écart des captures P2-3).
 */
export function FilterLayout({ filters, toolbar, children }: { filters: ReactNode; toolbar: ReactNode; children: ReactNode }) {
  return (
    <div className="cx-filter-layout">
      <aside className="sx-filters cx-live-filters" aria-label="Filtres">{filters}</aside>
      <div className="min-w-0">
        <div className="cx-tools" data-testid="listing-toolbar">{toolbar}</div>
        {children}
      </div>
    </div>
  );
}

/** L'adresse de la même liste dans l'autre vue : tous les paramètres sont gardés (recherche, filtres, tri, page), seul `vue` change. */
export function viewHref(action: string, sp: Record<string, string | string[] | undefined>, view: "galerie" | "liste"): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (k === "vue" || v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) p.append(k, one);
  }
  if (view === "liste") p.set("vue", "liste");
  const s = p.toString();
  return s ? `${action}?${s}` : action;
}

/** Galerie / Liste (spec 01 §5.3) : deux liens, l'état est dit par `aria-current` et visible par le trait ; la vue ne change ni les filtres ni le contenu. */
export function ViewToggle({ action, sp, view }: { action: string; sp: Record<string, string | string[] | undefined>; view: "galerie" | "liste" }) {
  // Galerie : le carré quadrillé « ▦ » de la maquette (L4), dessiné pour ne pas dépendre des polices.
  const grid = <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 5h14v14H5zM5 9.7h14M5 14.3h14M9.7 5v14M14.3 5v14" /></svg>;
  const list = <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
  return (
    <span className="inline-flex gap-2" data-testid="view-toggle">
      <Link href={viewHref(action, sp, "galerie")} className={`cx-action icon${view === "galerie" ? " on" : ""}`} aria-label="Galerie" {...(view === "galerie" ? { "aria-current": "true" as const } : {})}>{grid}</Link>
      <Link href={viewHref(action, sp, "liste")} className={`cx-action icon${view === "liste" ? " on" : ""}`} aria-label="Vue liste" {...(view === "liste" ? { "aria-current": "true" as const } : {})}>{list}</Link>
    </span>
  );
}
