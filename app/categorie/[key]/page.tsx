import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import "@/components/catalog/catalog.css";
import { CatalogCards, catalogCardData } from "@/components/catalog/catalog-card";
import { CatStrip, CategoryChildren, FilterLayout, ViewToggle } from "@/components/catalog/listing-layout";
import { CatalogIndex } from "@/components/catalog/catalog-index";
import { Atlas } from "@/components/catalog/atlas";
import { ListingControls } from "@/components/catalog/listing-controls";
import { ListingSort } from "@/components/catalog/listing-sort";
import { Pager } from "@/components/catalog/pager";
import { QuickOrder } from "@/components/catalog/quick-order";
import { StudioArea } from "@/components/catalog/studio";
import { onlineRequestClosed } from "@/components/checkout/closed-notice";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { categoryCrumbs, navigationOf } from "@/components/site/catalog-views";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { applyFilters, pageFilters as filtersOf, parseFilterChoice } from "@/lib/site-catalog/filters";
import { listFamilies, parseListingQuery } from "@/lib/site-catalog/listing";
import { count } from "@/components/site/format";
import { novelFamilies } from "@/lib/site-catalog/merchandising";
import { orderRubric } from "@/lib/site-catalog/rubric-order";
import { rubricImage } from "@/lib/site-catalog/rubric-image";
import { getShopSettings } from "@/lib/site-shop/source";
import { familyPrice } from "@/lib/site-catalog/listing-price";
import { catalogForPage } from "@/lib/site-catalog/page";
import { catalogBasis } from "@/lib/site-catalog/basis";
import { MediaImage } from "@/components/site/media-image";
import { absolute, categoryPath, publicOrigin } from "@/lib/seo/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const { key } = await params;
  const catalog = await catalogForPage();
  const nav = navigationOf(catalog);
  const cat = nav.node(key);
  // Une rubrique sans aucune famille (ni dans son sous-arbre) reste servie, mais ne doit jamais être indexée.
  const empty = cat !== null && cat.subtreeFamilyCount === 0;
  // 3.13 / 3.19 (S05) : titre et description de référencement de la rubrique (catalogue v2), sinon son nom ; adresse canonique.
  const seo = catalog.categories.find((c) => c.category_key === key) as { seo_title?: string | null; seo_description?: string | null } | undefined;
  const canonical = cat ? absolute(publicOrigin(process.env.SITE_PUBLIC_ORIGIN), categoryPath(key)) : null;
  return {
    title: seo?.seo_title || (cat?.name ?? "Catégorie introuvable"),
    ...(seo?.seo_description ? { description: seo.seo_description } : {}),
    ...(canonical ? { alternates: { canonical } } : {}),
    ...(empty ? { robots: { index: false, follow: true } } : {}),
  };
}

/** Catégorie : familles de tout le sous-arbre, classées en principal ou en secondaire (ordre du DTO). */
export default async function CategoryPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { key } = await params;
  const sp = await searchParams;
  const query = parseListingQuery(sp);
  const choice = parseFilterChoice(sp);
  const catalog = await catalogForPage();
  const nav = navigationOf(catalog);
  const cat = nav.node(key);
  if (!cat) notFound();
  const now = serverNowUtc();
  const shop = await getShopSettings();
  const noveltySlugs = new Set(novelFamilies(catalog.families, now, shop.noveltyDays, shop.noveltyCount).map((f) => f.slug));
  // Atlas D (spec 01 UX-C04) : un univers (racine) se parcourt d'abord ; sa liste de familles est à ?produits=1. Les autres rubriques sont des listes.
  const productsView = typeof sp["produits"] === "string";
  if (cat.parentKey === null && !productsView) return <Atlas catalog={catalog} nav={nav} root={cat} now={now} novelties={noveltySlugs} />;
  const context: Record<string, string> = cat.parentKey === null ? { produits: "1" } : {};
  const children = nav.visibleChildren(cat.key);
  const slugs = new Set(nav.familySlugs(cat.key));
  // Ordre par défaut = celui que la Factory a donné à la rubrique (cercle 3, 3.21) ; le tri choisi par le visiteur reste possible.
  const bySlug = new Map(catalog.families.map((f) => [f.slug, f]));
  const record = catalog.categories.find((c) => c.category_key === key);
  // CA-5 : l'ordre par défaut de la rubrique (gamme propre, promotions, nouveautés, le reste ; le rangement à la main joue à l'intérieur de chaque groupe), à l'instant servi.
  const allFamilies = orderRubric(nav.familySlugs(cat.key).flatMap((slug) => { const f = bySlug.get(slug); return f && slugs.has(slug) ? [f] : []; }), key, now, noveltySlugs);
  // CA-6 a : l'image choisie dans la Factory, sinon celle de la première famille dans l'ordre de la rubrique (avant les filtres et le tri du visiteur).
  const image = rubricImage(record?.image_sha256, allFamilies);
  // 4.27 : les filtres se calculent sur toutes les familles listées (sous-arbre) ; OU dans un filtre, ET entre filtres et avec le prix.
  const groups = filtersOf(allFamilies);
  const families = applyFilters(allFamilies, groups, choice);
  const listing = listFamilies(families, query, (f) => familyPrice(catalog, f, now));
  const pageParams: Record<string, string> = { ...context };
  if (query.minRaw.trim() !== "") pageParams["prix_min"] = query.minRaw;
  if (query.maxRaw.trim() !== "") pageParams["prix_max"] = query.maxRaw;
  if (query.sort !== "pertinence") pageParams["tri"] = query.sort;
  if (query.view === "liste") pageParams["vue"] = "liste";
  const pageFilters: Record<string, string[]> = {};
  for (const g of groups) {
    const chosen = (choice[g.param] ?? []).filter((v) => g.options.some((o) => o.value === v));
    if (chosen.length > 0) pageFilters[g.param] = chosen;
  }
  const notes: Record<string, string> = {};
  for (const f of allFamilies) {
    const anchor = nav.anchor(f.primary_category_key);
    if (anchor === null || !nav.chain(anchor).some((n) => n.key === key)) notes[f.slug] = "classée aussi ici";
  }
  const rootKey = nav.chain(nav.anchor(key) ?? key)[0]?.key ?? null;
  const cards = listing.rows.map((r) => catalogCardData(r.family, { catalog, nav, now, novelties: noveltySlugs, price: r.price, note: notes[r.family.slug] }));
  return (
    <div className="cx-main space-y-0">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, ...categoryCrumbs(catalog, key)]} />
      <div className="cx-title"><div><h1>{cat.name}</h1></div></div>
      <CategoryChildren items={children.map((c) => ({ key: c.key, name: c.name }))} />
      {(record?.intro_text || image) && (
        <div className="category-intro" data-testid="category-intro">
          {image && <div data-image-source={image.source}><MediaImage sha256={image.sha256} alt={cat.name} className="aspect-video w-full" /></div>}
          {record?.intro_text && <p className="whitespace-pre-line [overflow-wrap:anywhere]">{record.intro_text}</p>}
        </div>
      )}
      <CatStrip roots={nav.menu.map((n) => ({ key: n.key, name: n.name }))} current={rootKey} subcategories={children.map((c) => ({ key: c.key, name: c.name }))} />
      <FilterLayout
        filters={<>
          {allFamilies.length > 0 && <ListingControls formId="category-filters" action={`/categorie/${key}`} query={query} filters={groups} choice={choice} basis={catalogBasis(allFamilies)} hidden={{ ...context, ...(query.view === "liste" ? { vue: "liste" } : {}) }} />}
          <div className="mt-4 hidden lg:block"><QuickOrder /></div>
        </>}
        toolbar={<>
          <div className="cx-left"><p role="status" className="cx-total" data-testid="category-count">{count(listing.total)} famille{listing.total > 1 ? "s" : ""} dans cette catégorie.</p></div>
          {allFamilies.length > 0 && <div className="cx-right"><ListingSort formId="category-filters" sort={query.sort} /><ViewToggle action={`/categorie/${key}`} sp={sp} view={query.view} /></div>}
        </>}
      >
        {/* Studio F (01 UX-C06) : aperçu d'achat à droite des résultats, ouvert par la flèche d'une carte ou « Choisir le modèle » */}
        <StudioArea quoteClosed={onlineRequestClosed()}>
        {allFamilies.length === 0 ? (
          <p className="cx-empty-state">Aucune famille dans cette catégorie pour le moment. <Link href="/recherche" className="underline">Voir tout le catalogue</Link></p>
        ) : listing.rows.length === 0 ? (
          <p role="status" className="cx-empty-state">Aucune famille ne correspond à ces filtres.</p>
        ) : (
          query.view === "liste"
            ? <CatalogIndex cards={cards} label={`Familles de la catégorie ${cat.name}`} />
            : <CatalogCards cards={cards} label={`Familles de la catégorie ${cat.name}`} />
        )}
        <div className="mt-6"><Pager action={`/categorie/${key}`} params={{ ...pageParams, ...pageFilters }} page={listing.page} pages={listing.pages} /></div>
        </StudioArea>
        {/* Sur mobile, la commande rapide passe après les produits (elle gardait trois blocs avant la liste) */}
        <div className="mt-6 lg:hidden"><QuickOrder /></div>
      </FilterLayout>
    </div>
  );
}
