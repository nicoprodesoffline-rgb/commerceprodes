import type { Metadata } from "next";
import { notFound } from "next/navigation";
import "@/components/catalog/catalog.css";
import { CollectionListing } from "@/components/catalog/collection-listing";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { novelFamilies } from "@/lib/site-catalog/merchandising";
import { catalogForPage } from "@/lib/site-catalog/page";
import { getShopSettings } from "@/lib/site-shop/source";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nouveautés" };

/**
 * « Nouveautés » (N04–N06, spec 01 §5.5) : au plus N familles arrivées sur le SITE depuis moins de D jours (réglages SITE › Boutique, `first_published_at_utc`),
 * les dernières arrivées d'abord ; puis les mêmes filtres, tri, vue et pages que les autres listes. Aucune : introuvable, comme son entrée de menu.
 */
export default async function NoveltiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const catalog = await catalogForPage();
  const shop = await getShopSettings();
  const now = serverNowUtc();
  const families = novelFamilies(catalog.families, now, shop.noveltyDays, shop.noveltyCount);
  if (families.length === 0) notFound();
  return (
    <div className="cx-main">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: "Nouveautés" }]} />
      <div className="cx-title"><div><h1>Nouveautés</h1><p>Découvrez les derniers produits publiés.</p></div></div>
      <CollectionListing catalog={catalog} base={families} action="/nouveautes" sp={sp} now={now} novelties={new Set(families.map((f) => f.slug))}
        formId="novelty-filters" filterSet="prix-promo" label="Nouveautés" noun="parmi les nouveautés" empty={null} />
    </div>
  );
}
