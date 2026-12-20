import type { Metadata } from "next";
import { headers } from "next/headers";
import { turnstileSiteKey } from "@/lib/site-accounts/turnstile";
import Link from "next/link";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { telHref } from "@/components/site/format";
import { getShopSettings } from "@/lib/site-shop/source";
import { PageSections } from "@/components/content/sections";
import { publishedAt, fixedPageMetadata } from "@/components/content/published-page";
import { catalogForPage } from "@/lib/site-catalog/page";
import { MaintenanceClosed } from "@/components/layout/maintenance-banner";
import { MessageForm, type AboutProduct } from "@/components/contact/message-form";
import "@/components/checkout/transaction.css";

export const generateMetadata = (): Promise<Metadata> => fixedPageMetadata("/contact", { title: "Nous contacter" });

/**
 * Contact (V-E11, cercle 5 ligne 5.10 ; gabarit V5 03 UX-C17) : intro, horaires validés (C5) et le formulaire « Nous écrire », unique : coordonnées, message, et le produit concerné quand on vient d'une fiche
 * (`?produit=<adresse de la famille>`, cherchée dans le catalogue servi). Aucun téléphone, aucune adresse e-mail, aucune adresse postale en dur : les coordonnées sont pilotées depuis la Factory (S4).
 */
export const dynamic = "force-dynamic";

export default async function ContactPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { produit } = await searchParams;
  const shop = await getShopSettings();
  // « Une question sur ce produit » : la fiche d'où l'on vient (sa famille est cherchée dans le catalogue servi : jamais un nom ni une adresse venus du visiteur).
  let about: AboutProduct | null = null;
  if (typeof produit === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(produit) && produit.length <= 120) {
    const family = (await catalogForPage())?.familyBySlug(produit) ?? null;
    if (family !== null) about = { label: family.name, url: `/famille/${family.slug}`, public_item_key: null };
  }
  const edited = await publishedAt("/contact");   // cercle 3, 3.24 : le texte de contact publié par la Factory, au-dessus des coordonnées des réglages
  // Gabarit V5 (03 UX-C17) : intro, formulaire à gauche, encadré « Contact PRODES » à droite (empilés sur téléphone). Coordonnées : réglages publiés seulement, en texte.
  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: "Nous contacter" }]} />
      <div className="tx">
        <div className="quote-intro-v4">
          <span className="overline">À votre écoute</span>
          <h1>Comment pouvons-nous vous aider ?</h1>
          <p>Une question sur un produit, un projet ou votre commande ? Écrivez-nous.</p>
        </div>
        {edited && <div className="mb-6"><PageSections page={{ ...edited, sections: edited.sections.filter(s => s.type !== "hero") }} catalog={await catalogForPage()} /></div>}
        <div className="quote-v4-layout">
          {shop.maintenance.active ? <div className="v4-form"><MaintenanceClosed message={shop.maintenance.message} /></div> : <MessageForm product={about} siteKey={turnstileSiteKey(process.env)} nonce={(await headers()).get("x-nonce") ?? undefined} />}
          <aside className="quote-v4-aside" aria-labelledby="contact-prodes">
            <h2 id="contact-prodes">Contact PRODES</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {shop.phone && <><dt className="text-ink-3">Téléphone</dt><dd className="font-semibold" data-testid="shop-phone"><a href={telHref(shop.phone)} className="inline-flex min-h-11 items-center underline">{shop.phone}</a></dd></>}
              {shop.openingHours && <><dt className="text-ink-3">Horaires</dt><dd>{shop.openingHours}</dd></>}
              {shop.email && <><dt className="text-ink-3">E-mail</dt><dd className="break-all" data-testid="shop-email">{shop.email}</dd></>}
              {shop.address && <><dt className="text-ink-3">Adresse</dt><dd className="whitespace-pre-line" data-testid="shop-address">{shop.address}</dd></>}
              {shop.deliveryNotice && <><dt className="text-ink-3">Livraison</dt><dd>{shop.deliveryNotice}</dd></>}
            </dl>
            <div className="quote-help">
              <span>Un projet avec plusieurs produits ?</span>
              {/* P2-1 PARCOURS : pas de lien vers /devis depuis le contact (/devis renvoie au contact sans article : boucle). */}
              <Link href="/catalogue" className="v4-text-link">Un devis pour des articles du catalogue →</Link>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
