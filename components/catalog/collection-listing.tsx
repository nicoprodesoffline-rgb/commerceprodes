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
import { SEARCH_MAX, navigationOf, searchFamilies } from "@/components/site/catalog-views";
import { catalogBasis } from "@/lib/site-catalog/basis";
import type { Catalog, Family } from "@/lib/site-catalog/catalog";
import { applyFilters, pageFilters, parseFilterChoice, type FilterGroup } from "@/lib/site-catalog/filters";
import { cents, listFamilies, parseListingQuery, type FamilyPrice } from "@/lib/site-catalog/listing";
import { familyPrice } from "@/lib/site-catalog/listing-price";

/** Liste sans colonne de filtres : la barre d'outils et les résultats, en pleine largeur. */
function PlainLayout({ toolbar, children }: { filters: ReactNode; toolbar: ReactNode; children: ReactNode }) {
  return <div className="min-w-0"><div className="cx-tools" data-testid="listing-toolbar">{toolbar}</div>{children}</div>;
}

/**
 * Taux d'une promotion affichée sur la carte (prix barré publié et prix retenu), en pour cent ARRONDI À L'INFÉRIEUR : jamais plus que la réalité.
 * Calculé sur des centimes entiers, pour le seul filtre ; aucun prix n'est recalculé.
 */
function promoRate(price: FamilyPrice): string | null {
  const reference = price?.reference ? cents(price.reference) : null;
  const amount = price ? cents(price.amount) : null;
  if (reference === null || amount === null || reference <= amount) return null;
  const rate = ((reference - amount) * 100n) / reference;
  return rate > 0n ? String(rate) : null;
}

/** Les taux réellement présents, du plus petit au plus grand, comptés en familles ; aucun : pas de groupe. */
function promoGroup(rates: ReadonlyMap<Family, string>): FilterGroup | null {
  const counts = new Map<string, number>();
  for (const rate of rates.values()) counts.set(rate, (counts.get(rate) ?? 0) + 1);
  const options = [...counts].sort((a, b) => Number(a[0]) - Number(b[0])).map(([value, families]) => ({ value, families, text: `−${value} %` }));
  return options.length > 0 ? { label: "Promotion", param: "promo", options } : null;
}

/**
 * Liste d'une collection (spec 01 UX-C05 §5.5 : « mêmes composants / filtres / listing ») : les familles `base`, dans l'ordre reçu (la pertinence de
 * la collection), avec les filtres site_filters.v1, le prix, le tri, la vue et les pages de 24, comme la recherche et les rubriques. Rien n'est coupé
 * sans être dit : le total est toujours écrit et toutes les pages sont accessibles.
 */
export function CollectionListing({ catalog, base, action, sp, now, novelties, formId, label, noun, empty, filterSet = "tout" }: {
  catalog: Catalog; base: Family[]; action: string; sp: Record<string, string | string[] | undefined>; now: string; novelties: ReadonlySet<string>;
  formId: string; label: string; noun: string; empty: ReactNode;
  /** « aucun » : ni filtres ni barre des univers (Q18-029) ; « prix-promo » : recherche, prix et promotion seulement (Q18-030). */
  filterSet?: "tout" | "aucun" | "prix-promo";
}) {
  const nav = navigationOf(catalog);
  // Une liste sans filtres ignore aussi ceux d'une adresse ancienne : rien n'est retiré sans pouvoir être vu.
  const bare = filterSet === "aucun";
  const shown = bare ? Object.fromEntries(Object.entries(sp).filter(([k]) => k === "tri" || k === "vue" || k === "page")) : sp;
  const query = parseListingQuery(shown, SEARCH_MAX);
  const rates = new Map<Family, string>();
  if (filterSet === "prix-promo") {
    for (const f of base) {
      const rate = promoRate(familyPrice(catalog, f, now));
      if (rate !== null) rates.set(f, rate);
    }
  }
  const promo = promoGroup(rates);
  const choice = filterSet === "prix-promo" ? { promo: [shown["promo"] ?? []].flat() } : parseFilterChoice(shown);
  const groups = filterSet === "tout" ? pageFilters(base) : promo ? [promo] : [];
  const q = filterSet === "prix-promo" ? query.q.trim() : "";
  const found = q === "" ? null : new Set(searchFamilies(catalog, q));
  const searched = found === null ? base : base.filter((f) => found.has(f));
  const chosenRates = new Set((choice["promo"] ?? []).filter((v) => promo?.options.some((o) => o.value === v)));
  const kept = filterSet === "tout" ? applyFilters(searched, groups, choice) : chosenRates.size === 0 ? searched : searched.filter((f) => chosenRates.has(rates.get(f) ?? ""));
  const listing = listFamilies(kept, query, (f) => familyPrice(catalog, f, now));
  const params: Record<string, string | string[]> = {};
  if (q !== "") params["q"] = query.q;
  if (query.minRaw.trim() !== "") params["prix_min"] = query.minRaw;
  if (query.maxRaw.trim() !== "") params["prix_max"] = query.maxRaw;
  if (query.sort !== "pertinence") params["tri"] = query.sort;
  if (query.view === "liste") params["vue"] = "liste";
  for (const g of groups) {
    const chosen = (choice[g.param] ?? []).filter((v) => g.options.some((o) => o.value === v));
    if (chosen.length > 0) params[g.param] = chosen;
  }
  const cards = listing.rows.map((r) => catalogCardData(r.family, { catalog, nav, now, novelties, price: r.price }));
  const Layout = bare ? PlainLayout : FilterLayout;
  return (
    <>
      {!bare && <CatStrip roots={nav.menu.map((n) => ({ key: n.key, name: n.name }))} current={null} />}
      <Layout
        filters={!bare && base.length > 0 && <ListingControls formId={formId} action={action} query={query} filters={groups} choice={choice} basis={catalogBasis(base)} {...(query.view === "liste" ? { hidden: { vue: "liste" } } : {})} {...(filterSet === "prix-promo" ? { search: query.q } : {})} />}
        toolbar={<>
          <div className="cx-left"><p role="status" className="cx-total" data-testid="collection-count">{count(listing.total)} famille{listing.total > 1 ? "s" : ""} {noun}.</p></div>
          {base.length > 0 && (
            <div className="cx-right">
              <ListingSort formId={formId} sort={query.sort} /><ViewToggle action={action} sp={shown} view={query.view} />
              {/* Sans colonne de filtres, le tri a son propre formulaire, rangé avec lui pour ne pas compter comme un bloc de la barre. */}
              {bare && (
                <form id={formId} action={action} method="get" className="contents">
                  {query.view === "liste" && <input type="hidden" name="vue" value="liste" />}
                  <noscript><button type="submit" className="cx-action">Trier</button></noscript>
                </form>
              )}
            </div>
          )}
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
      </Layout>
    </>
  );
}
