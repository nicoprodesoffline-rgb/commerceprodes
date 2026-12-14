import type { ReactNode } from "react";
import { CatalogCards, catalogCardData } from "@/components/catalog/catalog-card";
import { CatalogIndex } from "@/components/catalog/catalog-index";
import { ListingControls } from "@/components/catalog/listing-controls";
import { CatStrip, FilterLayout, ViewToggle } from "@/components/catalog/listing-layout";
import { ListingSort } from "@/components/catalog/listing-sort";
import { Pager } from "@/components/catalog/pager";
import { StudioArea } from "@/components/catalog/studio";
import { onlineRequestClosed } from "@/components/checkout/closed-notice";
import { count } from "@/components/site/format";
import { navigationOf } from "@/components/site/catalog-views";
import { catalogBasis } from "@/lib/site-catalog/basis";
import type { Catalog, Family } from "@/lib/site-catalog/catalog";
import { applyFilters, pageFilters, parseFilterChoice } from "@/lib/site-catalog/filters";
import { listFamilies, parseListingQuery } from "@/lib/site-catalog/listing";
import { familyPrice } from "@/lib/site-catalog/listing-price";

/**
 * Liste d'une collection (spec 01 UX-C05 §5.5 : « mêmes composants / filtres / listing ») : les familles `base`, dans l'ordre reçu (la pertinence de
 * la collection), avec les filtres site_filters.v1, le prix, le tri, la vue et les pages de 24, comme la recherche et les rubriques. Rien n'est coupé
 * sans être dit : le total est toujours écrit et toutes les pages sont accessibles.
 */
export function CollectionListing({ catalog, base, action, sp, now, novelties, formId, label, noun, empty }: {
  catalog: Catalog; base: Family[]; action: string; sp: Record<string, string | string[] | undefined>; now: string; novelties: ReadonlySet<string>;
  formId: string; label: string; noun: string; empty: ReactNode;
}) {
  const nav = navigationOf(catalog);
  const query = parseListingQuery(sp);
  const choice = parseFilterChoice(sp);
  const groups = pageFilters(base);
  const listing = listFamilies(applyFilters(base, groups, choice), query, (f) => familyPrice(catalog, f, now));
  const params: Record<string, string | string[]> = {};
  if (query.minRaw.trim() !== "") params["prix_min"] = query.minRaw;
  if (query.maxRaw.trim() !== "") params["prix_max"] = query.maxRaw;
  if (query.sort !== "pertinence") params["tri"] = query.sort;
  if (query.view === "liste") params["vue"] = "liste";
  for (const g of groups) {
    const chosen = (choice[g.param] ?? []).filter((v) => g.options.some((o) => o.value === v));
    if (chosen.length > 0) params[g.param] = chosen;
  }
  const cards = listing.rows.map((r) => catalogCardData(r.family, { catalog, nav, now, novelties, price: r.price }));
  return (
    <>
      <CatStrip roots={nav.menu.map((n) => ({ key: n.key, name: n.name }))} current={null} />
      <FilterLayout
        filters={base.length > 0 && <ListingControls formId={formId} action={action} query={query} filters={groups} choice={choice} basis={catalogBasis(base)} {...(query.view === "liste" ? { hidden: { vue: "liste" } } : {})} />}
        toolbar={<>
          <div className="cx-left"><p role="status" className="cx-total" data-testid="collection-count">{count(listing.total)} famille{listing.total > 1 ? "s" : ""} {noun}.</p></div>
          {base.length > 0 && <div className="cx-right"><ListingSort formId={formId} sort={query.sort} /><ViewToggle action={action} sp={sp} view={query.view} /></div>}
        </>}
      >
        <StudioArea quoteClosed={onlineRequestClosed()}>
        {base.length === 0
          ? empty
          : listing.rows.length === 0
            ? <p role="status" className="cx-empty-state">Aucune famille ne correspond à ces filtres.</p>
            : query.view === "liste" ? <CatalogIndex cards={cards} label={label} /> : <CatalogCards cards={cards} label={label} />}
        <div className="mt-6"><Pager action={action} params={params} page={listing.page} pages={listing.pages} /></div>
        </StudioArea>
      </FilterLayout>
    </>
  );
}
