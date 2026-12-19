import Link from "next/link";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { activeAnnouncement, type ShopSettings } from "@/lib/site-shop/settings";

/**
 * Cercle 3, 3.23 : l'annonce de la boutique, entre son début et sa fin ; absente sinon. Le texte est affiché comme du texte (React l'échappe).
 * V5 (spec 01 UX-C02 §2.1) : au centre de la ligne utilitaire, sur une ligne, coupée par une ellipse si elle est longue ; le texte entier reste dans `title`.
 */
export function AnnouncementBanner({ shop }: { shop: ShopSettings }) {
  const banner = activeAnnouncement(shop, new Date(serverNowUtc()));
  if (!banner) return null;
  return banner.link ? (
    <Link href={banner.link} className="site-annonce" title={banner.text} data-testid="announcement-banner">{banner.text}</Link>
  ) : (
    <p className="site-annonce" role="status" title={banner.text} data-testid="announcement-banner">{banner.text}</p>
  );
}
