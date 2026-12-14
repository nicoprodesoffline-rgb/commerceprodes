import type { Metadata } from "next";
import Link from "next/link";
import "@/components/catalog/catalog.css";
import { CollectionListing } from "@/components/catalog/collection-listing";
import { ArrowIcon } from "@/components/catalog/listing-layout";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { navigationOf } from "@/components/site/catalog-views";
import { count } from "@/components/site/format";
import { MediaImage } from "@/components/site/media-image";
import type { Family } from "@/lib/site-catalog/catalog";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { novelFamilies } from "@/lib/site-catalog/merchandising";
import { catalogForPage } from "@/lib/site-catalog/page";
import { getShopSettings } from "@/lib/site-shop/source";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Gamme PRO-INTENS" };

/** Nombre d'entrées visuelles de rubriques sous le bandeau (maquette V5) : des raccourcis, la liste complète des familles suit en dessous. */
const RANGE_ENTRIES = 4;

/**
 * Gamme PRO-INTENS (V-E14, C11, spec 01 §5.5, B14) : les familles que la Factory publie comme gamme propre (`own_range` = vrai, C0 v2), jamais devinées
 * par le nom d'une catégorie ni par l'historique ; listées avec les mêmes filtres, tri, vue et pages de 24 que les autres listes, sans coupe cachée.
 * Bandeau : la photo de la première famille de la gamme (média du catalogue), sinon aucune ; puis jusqu'à 4 rubriques réelles qui portent la gamme.
 * Arguments : « NF certifié » et « Chorus Pro compatible » gardés tels quels (C8) ; la garantie de 10 ans de l'ancien site n'est pas reprise (C7).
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
  const entries: { key: string; name: string; family: Family }[] = [];
  for (const f of families) {
    const anchor = nav.anchor(f.primary_category_key);
    const node = anchor === null ? null : nav.node(anchor);
    if (node && !entries.some((e) => e.key === node.key)) entries.push({ key: node.key, name: node.name, family: f });
  }
  return (
    <div className="cx-main">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: "Gamme PRO-INTENS" }]} />
      <section className="v5-range" aria-labelledby="gamme-h" data-testid="range-banner">
        <div>
          <span className="cx-kicker">Notre gamme propriétaire</span>
          <h1 id="gamme-h">PRO-INTENS®</h1>
          <ul className="v5-range-args" aria-label="Arguments">
            <li><strong>NF certifié</strong> collectivités</li>
            <li><strong>Chorus Pro</strong> compatible</li>
          </ul>
          {families.length > 0 && <p className="cx-small" data-testid="gamme-count">{count(families.length)} famille{families.length > 1 ? "s" : ""} PRO-INTENS.</p>}
        </div>
        {cover && <div className="v5-range-media"><MediaImage sha256={cover.image_main_sha256} alt={cover.name} width={640} eager /></div>}
      </section>
      {entries.length > 0 && (
        <nav className="v5-range-cats" aria-label="Rubriques de la gamme" data-testid="range-categories">
          {entries.slice(0, RANGE_ENTRIES).map((e) => (
            <Link key={e.key} href={`/categorie/${e.key}`}>
              <span className="v5-range-thumb"><MediaImage sha256={e.family.image_main_sha256 || null} alt="" width={320} /></span>
              <b>{e.name}</b><ArrowIcon />
            </Link>
          ))}
        </nav>
      )}
      <CollectionListing catalog={catalog} base={families} action="/gamme-pro-intens" sp={sp} now={now} novelties={novelties}
        formId="range-filters" label="Familles de la gamme PRO-INTENS" noun="dans la gamme"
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
