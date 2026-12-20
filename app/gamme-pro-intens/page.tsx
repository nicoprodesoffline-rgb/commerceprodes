import type { Metadata } from "next";
import Link from "next/link";
import "@/components/catalog/catalog.css";
import { CollectionListing } from "@/components/catalog/collection-listing";
import { ArrowIcon } from "@/components/catalog/listing-layout";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { navigationOf } from "@/components/site/catalog-views";
import { MediaImage } from "@/components/site/media-image";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { novelFamilies } from "@/lib/site-catalog/merchandising";
import { catalogForPage } from "@/lib/site-catalog/page";
import { livePage } from "@/lib/site-content/blocks";
import { getEditorialSet } from "@/lib/site-content/source";
import { getShopSettings } from "@/lib/site-shop/source";
import { fixedPageMetadata } from "@/components/content/published-page";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Promise<Metadata> => fixedPageMetadata("/gamme-pro-intens", { title: "Gamme PRO-INTENS®" });

/** Nombre d'entrées visuelles automatiques de rubriques sous le bandeau (maquette V5) : des raccourcis, la liste complète des familles suit en dessous. */
const RANGE_ENTRIES = 4;

/**
 * Gamme PRO-INTENS (V-E14, C11, spec 01 §5.5, B14) : les familles que la Factory publie comme gamme propre (`own_range` = vrai, C0 v2), jamais devinées
 * par le nom d'une catégorie ni par l'historique ; listées avec le tri, la vue et les pages de 24 des autres listes, sans coupe cachée, et sans filtres (Q18-029).
 * Bandeau : le titre seul (Q18-026) et l'image du premier bloc qui en porte une dans la page de contenu « /gamme-pro-intens » (Q18-028) ; sans lui,
 * la photo de la première famille de la gamme (média du catalogue), sinon aucune.
 * Entrées (Q18-027) : les rubriques du bloc « category_grid » de la page de contenu « /gamme-pro-intens », dans son ordre ; sans ce bloc, jusqu'à
 * 4 rubriques réelles qui portent la gamme. La garantie de 10 ans de l'ancien site n'est pas reprise (C7).
 * Sans famille publiée : état vide dit simplement, sans promettre de date.
 */
export default async function ProIntensPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const catalog = await catalogForPage();
  const nav = navigationOf(catalog);
  const families = catalog.families.filter((f) => f.own_range === true);
  const now = serverNowUtc();
  const shop = await getShopSettings();
  const novelties = new Set(novelFamilies(catalog.families, now, shop.noveltyDays, shop.noveltyCount).map((f) => f.slug));
  const cover = families.find((f) => f.image_main_sha256);
  const content = (await getEditorialSet())?.pages.find((p) => p.slug === "/gamme-pro-intens");
  const sections = content ? livePage(content, now).sections : [];
  const grid = sections.find((s) => s.type === "category_grid");
  // Q18-028 : le premier bloc de la page qui porte une image la choisit pour le bandeau ; sinon la photo de la première famille.
  const chosen = sections.flatMap((s) => {
    if (s.type === "hero" && s.data.imageSha) return [{ sha: s.data.imageSha, alt: "Gamme PRO-INTENS®" }];
    if (s.type === "text_image") return [{ sha: s.data.media_sha, alt: s.data.imageAlt ?? "Gamme PRO-INTENS®" }];
    return [];
  })[0];
  const picture = chosen ?? (cover && { sha: cover.image_main_sha256, alt: cover.name });
  const entries: { key: string; name: string; imageSha: string | null }[] = [];
  if (grid?.type === "category_grid") {
    for (const key of grid.data.categories) {
      const node = nav.node(key);
      if (!node || node.subtreeFamilyCount === 0) continue;
      const slugs = new Set(nav.familySlugs(key));
      entries.push({ key, name: node.name, imageSha: families.find((f) => slugs.has(f.slug) && f.image_main_sha256)?.image_main_sha256 ?? null });
    }
  } else {
    for (const f of families) {
      const anchor = nav.anchor(f.primary_category_key);
      const node = anchor === null ? null : nav.node(anchor);
      if (node && entries.length < RANGE_ENTRIES && !entries.some((e) => e.key === node.key)) entries.push({ key: node.key, name: node.name, imageSha: f.image_main_sha256 || null });
    }
  }
  return (
    <div className="cx-main">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: "Gamme PRO-INTENS®" }]} />
      <section className="v5-range" aria-labelledby="gamme-h" data-testid="range-banner">
        <div>
          <h1 id="gamme-h">Gamme PRO-INTENS®</h1>
        </div>
        {picture && <div className="v5-range-media"><MediaImage sha256={picture.sha} alt={picture.alt} width={640} eager /></div>}
      </section>
      {entries.length > 0 && (
        <nav className="v5-range-cats" aria-label="Rubriques de la gamme" data-testid="range-categories">
          {entries.map((e) => (
            <Link key={e.key} href={`/categorie/${e.key}`}>
              <span className="v5-range-thumb"><MediaImage sha256={e.imageSha} alt="" width={320} /></span>
              <b>{e.name}</b><ArrowIcon />
            </Link>
          ))}
        </nav>
      )}
      <CollectionListing catalog={catalog} base={families} action="/gamme-pro-intens" sp={sp} now={now} novelties={novelties}
        formId="range-filters" filterSet="aucun" label="Familles de la gamme PRO-INTENS" noun="dans la gamme"
        empty={(
          <div className="cx-empty-state" data-testid="gamme-empty">
            <h2>Aucun produit publié</h2>
            <p className="mt-1">Aucun produit de la gamme n&apos;est publié pour le moment.</p>
            <Link href="/devis" className="cx-action red mt-3">Demander un devis sur mesure</Link>
          </div>
        )} />
    </div>
  );
}
