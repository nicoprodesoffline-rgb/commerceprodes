import { accountsEnabled } from "@/lib/site-accounts/config";
import Link from "next/link";
import { AnnouncementBanner } from "@/components/layout/announcement";
import { DEFAULT_SHOP, type ShopSettings } from "@/lib/site-shop/settings";

/**
 * Ligne utilitaire de la V5 (spec 01 UX-C02 §2.1) : blanche, fine ; à gauche la vocation, au centre l'annonce active de la boutique,
 * à droite le contact et l'aide (plus le compte quand les comptes sont ouverts). Horaires et avis de livraison : dans le pied de page.
 */
export function UtilityBar({ shop = DEFAULT_SHOP }: { shop?: ShopSettings }) {
  return (
    <div className="site-utility" data-testid="utility-bar">
      <div className="site-frame site-utility-row">
        <span>Équipements pour collectivités et professionnels</span>
        <AnnouncementBanner shop={shop} />
        <nav aria-label="Liens utiles" className="site-utility-links">
          {accountsEnabled() && <Link href="/compte">Mon compte</Link>}
          <Link href="/contact">Nous contacter</Link>
          <Link href="/faq">Aide et services</Link>
        </nav>
      </div>
    </div>
  );
}
