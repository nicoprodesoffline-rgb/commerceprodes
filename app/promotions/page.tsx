import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import "@/components/catalog/catalog.css";
import { CatalogCards, catalogCardData } from "@/components/catalog/catalog-card";
import { ArrowIcon, CatStrip } from "@/components/catalog/listing-layout";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { navigationOf } from "@/components/site/catalog-views";
import { count } from "@/components/site/format";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { familyPrice } from "@/lib/site-catalog/listing-price";
import { mirrorSections, novelFamilies, promoFamilies } from "@/lib/site-catalog/merchandising";
import { catalogForPage } from "@/lib/site-catalog/page";
import { getShopSettings } from "@/lib/site-shop/source";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Promotions" };

/**
 * Univers « Promotions » (M04, spec 01 §5.5) : les familles dont une fenêtre de prix en cours est une promotion ou porte un prix barré publié (C0), rangées par
 * rubrique du catalogue (fonction gardée : la maquette fait une seule liste), chaque rubrique entière, avec les cartes du catalogue. Aucune date de fin
 * montrée (M05), aucune remise calculée. Sans promotion : introuvable, comme son entrée de menu (M07).
 */
export default async function PromotionsPage() {
  const catalog = await catalogForPage();
  const now = serverNowUtc();
  const promos = promoFamilies(catalog.families, now);
  if (promos.length === 0) notFound();
  const nav = navigationOf(catalog);
  const shop = await getShopSettings();
  const novelties = new Set(novelFamilies(catalog.families, now, shop.noveltyDays, shop.noveltyCount).map((f) => f.slug));
  const sections = mirrorSections(nav.menu, promos, (key) => nav.anchor(key));
  return (
    <div className="cx-main">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: "Promotions" }]} />
      <div className="cx-title"><div><h1>Promotions</h1><p>Découvrez les offres actuellement disponibles.</p></div></div>
      <CatStrip roots={nav.menu.map((n) => ({ key: n.key, name: n.name }))} current={null} />
      <p role="status" className="cx-small mb-5" data-testid="collection-count">{count(promos.length)} famille{promos.length > 1 ? "s" : ""} en promotion.</p>
      <div className="space-y-10">
        {sections.map((s) => (
          <section key={s.key} aria-labelledby={`promo-${s.key}`} data-testid="promo-section">
            <div className="cx-sectionhead">
              <h2 id={`promo-${s.key}`}><Link href={`/categorie/${s.key}`} className="hover:text-brand">{s.name}</Link></h2>
              <Link href={`/categorie/${s.key}`} className="cx-link">{count(s.families.length)} famille{s.families.length > 1 ? "s" : ""} <ArrowIcon /></Link>
            </div>
            <CatalogCards label={`Promotions : ${s.name}`} cards={s.families.map((f) => catalogCardData(f, { catalog, nav, now, novelties, price: familyPrice(catalog, f, now) }))} />
          </section>
        ))}
      </div>
    </div>
  );
}
