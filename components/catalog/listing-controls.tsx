import Link from "next/link";
import type { ListingQuery } from "@/lib/site-catalog/listing";
import { money } from "@/components/site/format";
import { pastilleStyle } from "@/lib/site-catalog/color-swatch";
import type { AnyFilterGroup, FilterChoice } from "@/lib/site-catalog/filters";
import type { CatalogBasis } from "@/lib/site-catalog/basis";

/**
 * Filtres d'une liste (recherche ou catégorie), à gauche des résultats (spec 01 UX-C05 §5.2) : un formulaire GET, donc tout est dans l'adresse (bouton
 * Précédent, partage, rechargement). Sans script : « Appliquer » envoie le formulaire, un choix non appliqué reste dans le formulaire. Les valeurs
 * refusées sont dites, jamais corrigées en silence. « Réinitialiser » retire filtres et tri, garde le contexte (`hidden` : recherche, vue).
 * Les groupes sont ceux de site_filters.v1 (`pageFilters`), comptés en familles ; aucun filtre d'axe ajouté. La base fiscale du prix n'est écrite
 * que si le catalogue servi la déclare (`basis`).
 */
export function ListingControls({ formId, action, query, hidden, filters, choice, basis, search }: { formId: string; action: string; query: ListingQuery; hidden?: Record<string, string>; filters?: AnyFilterGroup[]; choice?: FilterChoice; basis?: CatalogBasis; search?: string }) {
  const active: string[] = [];
  if (search?.trim()) active.push(`Recherche : ${search.trim()}`);
  if (query.min !== null) active.push(`Prix ≥ ${money(`${query.min / 100n}.${String(query.min % 100n).padStart(2, "0")}`)}`);
  if (query.max !== null) active.push(`Prix ≤ ${money(`${query.max / 100n}.${String(query.max % 100n).padStart(2, "0")}`)}`);
  for (const g of filters ?? []) for (const v of choice?.[g.param] ?? []) if (g.options.some((o) => o.value === v)) active.push(`${g.label} : ${g.options.find((o) => o.value === v)?.text ?? v}`);
  const cleared = new URLSearchParams(hidden ?? {}).toString();
  return (
    <div data-testid="listing-controls">
      <form id={formId} action={action} method="get" aria-label="Filtrer et trier">
        {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <div className="sx-filter-title">
          <h2>Filtres</h2>
          <Link href={cleared ? `${action}?${cleared}` : action} className="cx-link" data-testid="filters-reset">Réinitialiser <span aria-hidden="true">×</span></Link>
        </div>
        {search !== undefined && (
          <fieldset className="sx-filter-group">
            <legend>Recherche</legend>
            <input name="q" type="search" aria-label="Rechercher un produit" defaultValue={search} maxLength={100} className="sx-filter-search" />
          </fieldset>
        )}
        <fieldset className="sx-filter-group">
          <legend>Prix à partir de{basis === "HT" ? " (HT)" : ""}</legend>
          <div className="sx-filter-prices">
            <label className="min-w-0">
              <span className="sr-only">Prix minimum (€)</span>
              <input name="prix_min" type="text" inputMode="decimal" placeholder="Min" defaultValue={query.minRaw} maxLength={12} />
            </label>
            <label className="min-w-0">
              <span className="sr-only">Prix maximum (€)</span>
              <input name="prix_max" type="text" inputMode="decimal" placeholder="Max" defaultValue={query.maxRaw} maxLength={12} />
            </label>
          </div>
        </fieldset>
        {(filters ?? []).map((g) => (
          <fieldset key={g.param} className="sx-filter-group" data-filter={g.param}>
            <legend>{g.label}</legend>
            <ul>
              {g.options.map((o) => {
                const tint = g.param === "coloris" ? pastilleStyle(o.value) : null;
                return (
                  <li key={o.value}>
                    <label>
                      <input type="checkbox" name={g.param} value={o.value} defaultChecked={(choice?.[g.param] ?? []).includes(o.value)} />
                      {tint && <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full border border-line-strong" style={tint} />}
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.text ?? o.value}</span>
                      <span className="text-ink-3">{o.families}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ))}
        <button type="submit" className="cx-action dark sx-apply">Appliquer</button>
      </form>
      {query.ignored.map((m) => <p key={m} role="note" className="sx-filter-note">{m}</p>)}
      {active.length > 0 && (
        <ul aria-label="Filtres actifs" className="sx-filter-active" data-testid="active-filters">
          {active.map((a) => <li key={a}>{a}</li>)}
        </ul>
      )}
    </div>
  );
}
