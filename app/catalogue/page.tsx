import type { Metadata } from "next";
import "@/components/catalog/catalog.css";
import { Atlas } from "@/components/catalog/atlas";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { navigationOf } from "@/components/site/catalog-views";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { novelFamilies } from "@/lib/site-catalog/merchandising";
import { catalogForPage } from "@/lib/site-catalog/page";
import { getShopSettings } from "@/lib/site-shop/source";
import { absolute, publicOrigin } from "@/lib/seo/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const canonical = absolute(publicOrigin(process.env.SITE_PUBLIC_ORIGIN), "/catalogue");
  return { title: "Le catalogue", ...(canonical ? { alternates: { canonical } } : {}) };
}

/**
 * Entrée de l'atlas (spec 01 UX-C04) : le premier univers publié, ou celui que choisit le sélecteur mobile (`?univers=`, formulaire sans script).
 * Un univers inconnu ou non racine retombe sur le premier, sans erreur. Chaque univers a aussi sa propre adresse, /categorie/{clé}.
 */
export default async function CataloguePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const catalog = await catalogForPage();
  const nav = navigationOf(catalog);
  const wanted = typeof sp["univers"] === "string" ? sp["univers"] : "";
  const root = nav.menu.find((r) => r.key === wanted) ?? nav.menu[0];
  if (!root) {
    return (
      <div className="cx-main">
        <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: "Catalogue" }]} />
        <div className="cx-title"><div><h1>Le catalogue</h1></div></div>
        <p className="cx-empty-state">Aucun univers n&apos;est publié pour le moment.</p>
      </div>
    );
  }
  const now = serverNowUtc();
  const shop = await getShopSettings();
  const novelties = new Set(novelFamilies(catalog.families, now, shop.noveltyDays, shop.noveltyCount).map((f) => f.slug));
  return <Atlas catalog={catalog} nav={nav} root={root} now={now} novelties={novelties} />;
}
