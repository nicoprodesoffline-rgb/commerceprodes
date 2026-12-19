import type { Metadata, Viewport } from "next";
import { CartProvider } from "@/components/cart/cart-provider";
import { SiteFooter } from "@/components/layout/footer";
import { CompareBar } from "@/components/site/compare-bar";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { onlineRequestClosed } from "@/components/checkout/closed-notice";
import { publishedAt } from "@/components/content/published-page";
import { MaintenanceBanner } from "@/components/layout/maintenance-banner";
import { SiteHeader } from "@/components/layout/site-header";
import { navigationOf } from "@/components/site/catalog-views";
import type { MenuCategory } from "@/components/layout/category-menu";
import type { NavNode } from "@/lib/site-catalog/navigation";
import { MediaPolicyProvider } from "@/components/site/media-policy";
import { imagesAllowed } from "@/lib/site-catalog/media-policy";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { novelFamilies, promoFamilies } from "@/lib/site-catalog/merchandising";
import { catalogBasis } from "@/lib/site-catalog/basis";
import { catalogOrNull } from "@/lib/site-catalog/page";
import { loadUniverse } from "@/lib/site-content/source";
import { getShopSettings } from "@/lib/site-shop/source";
import { homeJsonLd, publicOrigin, robotsDirective } from "@/lib/seo/seo";
import { StructuredData } from "@/components/seo/structured-data";
import "./globals.css";

// Toutes les pages sont rendues à la demande : génération servie et instant serveur lus au runtime.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  icons: { icon: "/logo-prodes.png" },
  title: { default: "Catalogue PRODES", template: "%s | PRODES" },
  // 3.19 (S10) : fermé aux moteurs tant que le réglage SITE_SEARCH_ENGINES n'est pas « open » ; l'ouverture est une décision de l'Owner.
  robots: robotsDirective(process.env),
  // Partage social (T-T15) : titre et description sobres, jamais une marque déclarée à un moteur (C22) ni une image inventée.
  description: "Catalogue PRODES : mobilier, signalisation et équipements pour les collectivités. Livraison incluse.",
  openGraph: { type: "website", locale: "fr_FR", siteName: "PRODES", title: "Catalogue PRODES", description: "Mobilier, signalisation et équipements pour les collectivités. Livraison incluse." },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

const toMenu = (nodes: NavNode[]): MenuCategory[] => nodes.map((n) => ({ key: n.key, name: n.name, children: toMenu(n.children) }));

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const catalog = await catalogOrNull();
  const universe = await loadUniverse();
  const shop = await getShopSettings();
  // Promotions et Nouveautés : une entrée de menu seulement s'il y a quelque chose à y voir (M07, N06).
  // PRO-INTENS® : seulement si la Factory publie des familles de la gamme propre (`own_range`), même règle que la page de la gamme (spec 01 §2.1).
  const shopEntries: { href: string; label: string }[] = [];
  if (catalog) {
    const now = serverNowUtc();
    if (catalog.families.some((f) => f.own_range === true)) shopEntries.push({ href: "/gamme-pro-intens", label: "La gamme PRO-INTENS®" });
    if (promoFamilies(catalog.families, now).length > 0) shopEntries.push({ href: "/promotions", label: "Promotions" });
    if (novelFamilies(catalog.families, now, shop.noveltyDays, shop.noveltyCount).length > 0) shopEntries.push({ href: "/nouveautes", label: "Nouveautés" });
  }
  const roots = catalog ? toMenu(navigationOf(catalog).menu) : [];
  // Devis express mène au contact quand la demande en ligne est fermée (spec 01 §2.1 et §2.2).
  const quoteHref = onlineRequestClosed() ? "/contact" : "/devis";
  // « Livraison » n'existe que publiée (3.24) : pas de lien vers elle sinon (spec 01 §2.4, aucun lien mort).
  const delivery = (await publishedAt("/livraison")) !== null;
  return (
    <html lang="fr">
      <body className="flex min-h-screen flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0">
        {/* 3.19 (S12) : Organisation et Recherche du site, sur toutes les pages ; les coordonnées viendront des réglages de la boutique (3.23). */}
        <StructuredData value={homeJsonLd(publicOrigin(process.env.SITE_PUBLIC_ORIGIN), null)} />
        <a href="#contenu" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-[9px] focus:bg-white focus:px-4 focus:py-2">
          Aller au contenu
        </a>
        <MediaPolicyProvider showImages={imagesAllowed(catalog?.meta.data_label)}>
          <CartProvider>
            <MaintenanceBanner shop={shop} />
            <SiteHeader categories={roots} shop={shop} shopEntries={shopEntries} quoteHref={quoteHref} />
            {/* Fixée en bas de l'écran ; placée ici pour que le clavier l'atteigne avant le contenu et le pied de page. */}
            <MobileBottomNav quoteHref={quoteHref} />
            <main id="contenu" tabIndex={-1} className="site-frame site-main flex-1">
              {children}
            </main>
            <SiteFooter meta={catalog?.meta ?? null} basis={catalog ? catalogBasis(catalog.families, catalog.meta.payload_sha256) : "NOT_DECLARED"} shop={shop} universe={universe} shopEntries={shopEntries} quoteHref={quoteHref} delivery={delivery} />
            <CompareBar />
          </CartProvider>
        </MediaPolicyProvider>
      </body>
    </html>
  );
}
