import Image from "next/image";
import Link from "next/link";
import { UniverseBar, type ShopEntry } from "@/components/layout/universe-bar";
import { accountsEnabled } from "@/lib/site-accounts/config";
import type { CatalogBasis } from "@/lib/site-catalog/basis";
import type { CatalogMeta } from "@/lib/site-catalog/catalog";
import type { PublishedPage } from "@/lib/site-content/pages";
import { DEFAULT_SHOP, type ShopSettings } from "@/lib/site-shop/settings";

/**
 * Pied de page V5 (spec 01 UX-C02 §2.4) : fond #f5f5f5 pleine largeur, quatre colonnes (marque, Le catalogue, Nos services, Informations).
 * Coordonnées, horaires et avis de livraison viennent des réglages de la boutique (3.23) ; gamme PRO-INTENS® et Promotions seulement s'il y a quelque chose à y voir ;
 * « Livraison » seulement si sa page est publiée (elle n'existe que publiée) ; pages éditoriales publiées dans « Informations ». Aucun lien mort.
 */
export function SiteFooter({ meta, shop = DEFAULT_SHOP, universe = [], shopEntries = [], quoteHref = "/devis", delivery = false }: { meta: CatalogMeta | null; basis: CatalogBasis; shop?: ShopSettings; universe?: PublishedPage[]; shopEntries?: ShopEntry[]; quoteHref?: "/devis" | "/contact"; delivery?: boolean }) {
  const range = shopEntries.find((e) => e.href === "/gamme-pro-intens");
  const promotions = shopEntries.find((e) => e.href === "/promotions");
  return (
    <footer className="site-footer print:hidden">
      <div className="site-frame site-footer-grid">
        <div className="site-footer-brand">
          <Link href="/" aria-label="PRODES — accueil du catalogue" className="site-brand">
            <Image src="/logo-prodes.png" alt="" width={37} height={37} />
            <span>PRODES</span>
          </Link>
          <p>Mobilier, signalisation et équipements pour les collectivités.</p>
          {!meta && <p data-testid="unavailable-banner">Catalogue momentanément indisponible.</p>}
          <p>{shop.openingHours}</p>
          <p>{shop.deliveryNotice}</p>
          {shop.phone && <p data-testid="shop-phone">{shop.phone}</p>}
          {shop.email && <p data-testid="shop-email">{shop.email}</p>}
          {shop.address && <p className="whitespace-pre-line" data-testid="shop-address">{shop.address}</p>}
          <p>© PRODES — Tous droits réservés</p>
        </div>
        <nav aria-label="Le catalogue">
          <h3>Le catalogue</h3>
          <ul>
            <li><Link href="/recherche">Tous les produits</Link></li>
            <li><Link href="/catalogue">Tous les univers</Link></li>
            {range && <li><Link href={range.href}>Gamme {range.label}</Link></li>}
            {promotions && <li><Link href={promotions.href}>{promotions.label}</Link></li>}
            <li><Link href="/favoris">Ma sélection</Link></li>
            <li><Link href="/comparer">Comparateur</Link></li>
          </ul>
        </nav>
        <nav aria-label="Nos services">
          <h3>Nos services</h3>
          <ul>
            <li><Link href={quoteHref}>{quoteHref === "/devis" ? "Devis express" : "Demande par contact"}</Link></li>
            {delivery && <li><Link href="/livraison">Livraison</Link></li>}
            <li><Link href="/contact">Nous contacter</Link></li>
            <li><Link href="/panier">Panier</Link></li>
          </ul>
        </nav>
        <div>
          <h3>Informations</h3>
          <nav aria-label="Informations pratiques">
            <ul>
              <li><Link href="/faq">Questions fréquentes</Link></li>
              <li><Link href="/conditions-generales-de-vente">Conditions générales de vente</Link></li>
              <li><Link href="/mentions-legales">Mentions légales</Link></li>
              <li><Link href="/confidentialite">Confidentialité</Link></li>
              {accountsEnabled() && <li><Link href="/compte">Mon compte</Link></li>}
              <li><Link href="/recu">Consulter un reçu</Link></li>
              {shop.footerLinks.map((l) => <li key={l.url + l.label}><Link href={l.url}>{l.label}</Link></li>)}
            </ul>
          </nav>
          <UniverseBar entries={universe} />
        </div>
      </div>
    </footer>
  );
}
