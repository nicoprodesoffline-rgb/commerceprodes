import type { Metadata } from "next";
import Link from "next/link";
import "@/components/catalog/catalog.css";
import { CatalogCards, catalogCardData } from "@/components/catalog/catalog-card";
import { CatStrip, FilterLayout, ViewToggle } from "@/components/catalog/listing-layout";
import { CatalogIndex } from "@/components/catalog/catalog-index";
import { ListingControls } from "@/components/catalog/listing-controls";
import { ListingSort } from "@/components/catalog/listing-sort";
import { Pager } from "@/components/catalog/pager";
import { StudioArea } from "@/components/catalog/studio";
import { onlineRequestClosed } from "@/components/checkout/closed-notice";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { SEARCH_MAX, navigationOf, searchFamilies } from "@/components/site/catalog-views";
import { novelFamilies } from "@/lib/site-catalog/merchandising";
import { getShopSettings } from "@/lib/site-shop/source";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { listFamilies, parseListingQuery } from "@/lib/site-catalog/listing";
import { count } from "@/components/site/format";
import { familyPrice } from "@/lib/site-catalog/listing-price";
import { catalogForPage } from "@/lib/site-catalog/page";
import { catalogBasis } from "@/lib/site-catalog/basis";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Catalogue" };

/**
 * Tout le catalogue, ou les résultats d'une recherche serveur (nom / slug de Famille, ou référence `PI-…`). Filtre de prix, tri et pages dans l'adresse.
 * La requête est rendue échappée par React ; le prix de chaque carte est celui que le serveur retient à l'instant du rendu.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const query = parseListingQuery(sp, SEARCH_MAX);
  const q = query.q;
  const catalog = await catalogForPage();
  const nav = navigationOf(catalog);
  const base = q.trim() === "" ? catalog.families : searchFamilies(catalog, q);
  const now = serverNowUtc();
  const listing = listFamilies(base, query, (f) => familyPrice(catalog, f, now));
  const shop = await getShopSettings();
  const novelties = new Set(novelFamilies(catalog.families, now, shop.noveltyDays, shop.noveltyCount).map((f) => f.slug));
  const params: Record<string, string> = {};
  if (q.trim() !== "") params["q"] = q;
  if (query.minRaw.trim() !== "") params["prix_min"] = query.minRaw;
  if (query.maxRaw.trim() !== "") params["prix_max"] = query.maxRaw;
  if (query.sort !== "pertinence") params["tri"] = query.sort;
  if (query.view === "liste") params["vue"] = "liste";
  const cards = listing.rows.map((r) => catalogCardData(r.family, { catalog, nav, now, novelties, price: r.price }));
  const all = q.trim() === "";
  return (
    <div className="cx-main">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: all ? "Catalogue" : "Recherche" }]} />
      <div className="cx-title"><div><h1>{all ? "Tous les produits" : <>Résultats pour «&nbsp;<span data-testid="search-term">{q}</span>&nbsp;»</>}</h1></div></div>
      <CatStrip roots={nav.menu.map((n) => ({ key: n.key, name: n.name }))} current="tous" />
      <FilterLayout
        filters={<ListingControls formId="search-filters" action="/recherche" query={query} basis={catalogBasis(catalog.families, catalog.meta.payload_sha256)} hidden={{ ...(all ? {} : { q }), ...(query.view === "liste" ? { vue: "liste" } : {}) }} />}
        toolbar={<>
          <div className="cx-left">
            <p role="status" className="cx-total" data-testid="search-count">
              {listing.total === 0
                ? all
                  ? "Aucune famille ne correspond à ces filtres."
                  : <>Aucune famille ne correspond à « <span className="font-medium text-ink">{q}</span> »{listing.filtered ? " avec ces filtres" : ""}.</>
                : all
                  ? <>{count(listing.total)} famille{listing.total > 1 ? "s" : ""}.</>
                  : <>{count(listing.total)} famille{listing.total > 1 ? "s" : ""} pour « <span className="font-medium text-ink">{q}</span> ».</>}
            </p>
          </div>
          <div className="cx-right"><ListingSort formId="search-filters" sort={query.sort} /><ViewToggle action="/recherche" sp={sp} view={query.view} /></div>
        </>}
      >
        <StudioArea quoteClosed={onlineRequestClosed()}>
        {listing.rows.length > 0
          ? query.view === "liste" ? <CatalogIndex cards={cards} label="Familles du catalogue" /> : <CatalogCards cards={cards} label="Familles du catalogue" />
          : base.length === 0 && !all
            ? <p className="cx-empty-state">Aucun résultat. Vérifiez l&apos;orthographe, essayez un mot plus court, ou <Link href="/recherche" className="underline">parcourez tout le catalogue</Link>.</p>
            : <p className="cx-empty-state">Aucune famille ne correspond à ces filtres. <Link href={all ? "/recherche" : `/recherche?${new URLSearchParams({ q })}`} className="underline">Réinitialiser les filtres</Link></p>}
        <div className="mt-6"><Pager action="/recherche" params={params} page={listing.page} pages={listing.pages} /></div>
        </StudioArea>
      </FilterLayout>
    </div>
  );
}
