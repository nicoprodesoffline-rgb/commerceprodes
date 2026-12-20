import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { CategoryMenu, type MenuCategory } from "@/components/layout/category-menu";
import { HeaderActions, HeaderCompaction } from "@/components/layout/header-actions";
import { LiveSearch } from "@/components/layout/live-search";
import { UtilityBar } from "@/components/layout/utility-bar";
import { DEFAULT_SHOP, type ShopSettings } from "@/lib/site-shop/settings";

export type ShopEntry = { href: string; label: string };

/**
 * En-tête V5 (spec 01 UX-C02 §2.1) : trois lignes blanches séparées d'un trait fin.
 * 1. Ligne utilitaire. 2. Logo, recherche, gestes (sélection, devis, panier). 3. Catalogue (méga-menu), puis PRO-INTENS®, Promotions et
 * Nouveautés seulement quand il y a quelque chose à y voir (`shopEntries` : own_range publié, M07, N06). Les pages éditoriales sont listées dans le pied de page.
 */
export function SiteHeader({ categories, shop = DEFAULT_SHOP, shopEntries = [], quoteHref = "/devis" }: { categories: MenuCategory[]; shop?: ShopSettings; shopEntries?: ShopEntry[]; quoteHref?: "/devis" | "/contact" }) {
  return (
    <header className="site-header">
      <HeaderCompaction />
      <UtilityBar shop={shop} />
      <div className="site-header-main">
        <div className="site-frame site-header-row">
          <Link href="/" className="site-brand" aria-label="PRODES — accueil du catalogue">
            <Image src="/logo-prodes.png" alt="" width={37} height={37} priority />
            <span>PRODES</span>
          </Link>
          <Suspense fallback={<div className="site-search invisible" aria-hidden="true" data-testid="search-placeholder" />}><LiveSearch /></Suspense>
          <HeaderActions quoteHref={quoteHref} />
        </div>
      </div>
      <nav aria-label="Navigation principale" className="site-nav">
        <div className="site-frame site-nav-row">
          <CategoryMenu categories={categories} />
          {shopEntries.map(({ href, label }) => (
            <Link key={href} href={href} className={href === "/gamme-pro-intens" ? "site-nav-link site-nav-range" : "site-nav-link"}>{label}</Link>
          ))}
        </div>
      </nav>
    </header>
  );
}
