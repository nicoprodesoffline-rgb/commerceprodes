import type { Metadata } from "next";
import "@/components/home/home.css";
import { absolute, publicOrigin } from "@/lib/seo/seo";
import { PageSections } from "@/components/content/sections";
import { getEditorialSet } from "@/lib/site-content/source";
import { livePage, selectionFamilies } from "@/lib/site-content/blocks";
import { editorialMetadata } from "@/lib/site-content/metadata";
import type { Section } from "@/lib/site-content/model";
import { isLocalLink } from "@/lib/site-content/validate";
import { CatalogCards, catalogCardData } from "@/components/catalog/catalog-card";
import { HeroCarousel, type HeroSlide } from "@/components/home/hero-carousel";
import { BigRail, Campaign, OffersBelt, Services, UniverseIndex, type HomeFamily } from "@/components/home/home-v5";
import { navigationOf } from "@/components/site/catalog-views";
import { count } from "@/components/site/format";
import { onlineRequestClosed } from "@/components/checkout/closed-notice";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { familyPrice, familyUnpriced } from "@/lib/site-catalog/listing-price";
import { imagesAllowed } from "@/lib/site-catalog/media-policy";
import type { Family } from "@/lib/site-catalog/catalog";
import { catalogForPage } from "@/lib/site-catalog/page";
import { getShopSettings } from "@/lib/site-shop/source";
import { isPromoNow, novelFamilies } from "@/lib/site-catalog/merchandising";

export const dynamic = "force-dynamic";
const HOME_FAMILIES = 12;
const UNIVERSE_THUMBS = 4;
/** Familles de la gamme montrées par la campagne : couverture, panneau, deux objets. */
const CAMPAIGN_FAMILIES = 4;

export async function generateMetadata(): Promise<Metadata> {
  const found = (await getEditorialSet())?.pages.find(p => p.slug === "/");
  // CA-4 : les blocs hors de leurs dates ne sont pas dessinés, tous types confondus, avant même de chercher le bandeau ou la grille.
  const page = found ? livePage(found, serverNowUtc()) : found;
  // 3.19 (S11) : l'accueil a sa canonique, même sans page éditoriale.
  const canonical = absolute(publicOrigin(process.env.SITE_PUBLIC_ORIGIN), "/");
  const metadata = page ? editorialMetadata({ ...page, canonical: page.canonical || "/" }, process.env.SITE_PUBLIC_ORIGIN) : {};
  return canonical && !metadata.alternates ? { ...metadata, alternates: { canonical } } : metadata;
}

type Selection = Extract<Section, { type: "selection" }>;

/**
 * Accueil V5 (spec 01 UX-C03 ; décisions EC A à D du 13/12) : les blocs publiés de la page « / », EN COURS (CA-4, à l'instant du serveur), vont dans les
 * emplacements fixes de la maquette, l'ordre publié jouant à l'intérieur de chacun :
 *   hero (tous les blocs « hero » = diapos) → services (réglages boutique) → campagne (1er « selection » own_range, sinon les familles own_range du
 *   catalogue) → offres (1er « selection » promotions) → index des univers (« category_grid », sinon la navigation publiée) → sélections datées (les
 *   autres « selection ») → rails grand format (« product_carousel ») → les autres blocs, comme avant.
 * Sans « product_carousel » : le repli d'avant (« À découvrir au catalogue », 12 familles, format normal). Une référence absente retire sa carte, jamais le bloc.
 * Aucun texte, prix ou visuel inventé ; une pièce sans contenu n'est pas dessinée.
 */
export default async function HomePage() {
  const catalog = await catalogForPage();
  const shop = await getShopSettings();
  const editorial = await getEditorialSet();
  const found = editorial?.pages.find(p => p.slug === "/");
  const now = serverNowUtc();
  // CA-4 : les blocs hors de leurs dates ne sont pas dessinés, tous types confondus.
  const page = found ? livePage(found, now) : found;
  const sections = page?.sections ?? [];
  const nav = navigationOf(catalog);
  const images = imagesAllowed(catalog.meta.data_label);
  const byKey = new Map(catalog.families.map((f) => [f.public_family_key, f]));
  const chosenImages = new Map((catalog.categories ?? []).map((c) => [c.category_key, c.image_sha256]));
  const bySlug = new Map(catalog.families.map((f) => [f.slug, f]));
  const categoryOf = (f: Family) => { const a = nav.anchor(f.primary_category_key); return a === null ? null : (nav.node(a)?.name ?? null); };
  const home = (f: Family): HomeFamily => ({ slug: f.slug, name: f.name, imageSha: images ? (f.image_main_sha256 || null) : null, category: categoryOf(f) });
  const resolve = (keys: readonly string[]) => keys.flatMap((k) => { const f = byKey.get(k); return f ? [f] : []; });
  const used = new Set<Section>();

  // 1. Hero : chaque bloc « hero » en cours est une diapo ; sans bloc, le titre de la page (ou celui d'avant) sur fond neutre.
  const heroes = sections.filter((s): s is Extract<Section, { type: "hero" }> => s.type === "hero");
  heroes.forEach((h) => used.add(h));
  const slides: HeroSlide[] = heroes.length > 0
    ? heroes.map((h) => ({ title: h.data.title, text: h.data.text ?? null, href: h.data.link && isLocalLink(h.data.link) ? h.data.link : "/catalogue", linkLabel: h.data.linkLabel ?? "Explorer le catalogue", imageSha: images ? (h.data.imageSha ?? null) : null }))
    : [{ title: page?.title || "Équipements pour collectivités", text: "Mobilier, signalisation et équipements pour accompagner vos projets.", href: "/catalogue", linkLabel: "Explorer le catalogue", imageSha: null }];

  // 2. Services : réglages de la boutique ; la livraison mène à sa page seulement si elle existe ; le devis devient « nous contacter » si la demande est fermée.
  const references = catalog.families.reduce((n, f) => n + f.items.length, 0);
  // Q18-007 : la ligne ne porte que le nombre servi ; horaires et base fiscale restent au pied de page et sur les fiches.
  const facts = references > 0 ? [`${count(references)} référence${references > 1 ? "s" : ""} au catalogue`] : [];
  const deliveryPage = editorial?.pages.some((p) => p.slug === "/livraison") === true;

  // 3. Campagne : le 1er bloc « selection » de la gamme propre, sinon les familles own_range publiées du catalogue.
  const selections = sections.filter((s): s is Selection => s.type === "selection");
  const rangeBlock = selections.find((s) => s.data.source === "own_range");
  if (rangeBlock) used.add(rangeBlock);
  const ownRange = catalog.families.filter((f) => f.own_range === true);
  const campaignFamilies = (rangeBlock ? resolve(selectionFamilies(rangeBlock, now)) : ownRange).slice(0, CAMPAIGN_FAMILIES);

  // 4. Offres du moment : le 1er bloc « selection » promotions ; seules les familles en promotion à cet instant.
  const promoBlock = selections.find((s) => s.data.source === "promotions");
  if (promoBlock) used.add(promoBlock);
  const deals = promoBlock ? resolve(selectionFamilies(promoBlock, now)).filter((f) => isPromoNow(f, now)).map((f) => {
    const from = familyPrice(catalog, f, now);
    return { ...home(f), from, unpriced: from === null ? familyUnpriced(catalog, f, now) : null };
  }) : [];

  // 5. Index des univers : le bloc « category_grid » (son ordre), sinon les univers de la navigation publiée (leur ordre publié).
  const gridBlock = sections.find((s): s is Extract<Section, { type: "category_grid" }> => s.type === "category_grid");
  if (gridBlock) used.add(gridBlock);
  const universes = (gridBlock ? gridBlock.data.categories.flatMap((k) => { const n = nav.node(k); return n && n.subtreeFamilyCount > 0 ? [n] : []; }) : nav.menu)
    // L'image choisie dans la Factory pour la rubrique l'emporte, seule (le choix à la main, comme à l'atlas). Sinon (Q18-019) jusqu'à 4 vignettes,
    // les premières photos distinctes de ses familles dans l'ordre publié (rangement à la main d'abord).
    .map((n) => {
      const chosen = chosenImages.get(n.key);
      return { key: n.key, name: n.name, chosen: Boolean(chosen), imageShas: images ? (chosen ? [chosen] : [...new Set(nav.familySlugs(n.key).flatMap((s) => bySlug.get(s)?.image_main_sha256 || []))].slice(0, UNIVERSE_THUMBS)) : [] };
    });

  // 6. Sélections datées : les autres blocs « selection », dans l'ordre publié.
  const dated = selections.filter((s) => !used.has(s));
  dated.forEach((s) => used.add(s));

  // 7. Rails grand format : les blocs « product_carousel », dans l'ordre publié.
  const carousels = sections.filter((s): s is Extract<Section, { type: "product_carousel" }> => s.type === "product_carousel");
  carousels.forEach((s) => used.add(s));
  // Repli (décision EC C, puis cartes E : une seule carte sur l'accueil, sans badge écrit en dur).
  const fallback = carousels.length === 0 ? catalog.families.slice(0, HOME_FAMILIES) : [];
  const novelties = fallback.length > 0 ? new Set(novelFamilies(catalog.families, now, shop.noveltyDays, shop.noveltyCount).map((f) => f.slug)) : new Set<string>();

  const rest = sections.filter((s) => !used.has(s));
  return (
    <div className="mag-home min-w-0">
      <HeroCarousel slides={slides} />
      <Services delivery={shop.deliveryNotice} deliveryHref={deliveryPage ? "/livraison" : null} quoteClosed={onlineRequestClosed()} facts={facts} />
      <Campaign title={rangeBlock?.data.title || "PRO-INTENS®"} families={campaignFamilies.map(home)} total={ownRange.length || campaignFamilies.length} />
      <OffersBelt title={promoBlock?.data.title || "Les offres du moment"} deals={deals} />
      <UniverseIndex title={gridBlock?.data.title || "Nos univers"} universes={universes} />
      {dated.map((s, i) => <BigRail key={`d${i}`} id={`home-dated-${i}`} title={s.data.title ?? ""} families={resolve(selectionFamilies(s, now)).map(home)} dated />)}
      {carousels.map((s, i) => <BigRail key={`c${i}`} id={`home-rail-${i}`} title={s.data.title ?? ""} families={resolve(s.data.families).map(home)} />)}
      {fallback.length > 0 && <section id="familles" aria-labelledby="fam-h" className="mag-section cx-main">
        <div className="cx-sectionhead"><h2 id="fam-h">À découvrir au catalogue</h2></div>
        <CatalogCards label="Produits à découvrir" cards={fallback.map((f) => catalogCardData(f, { catalog, nav, now, novelties, price: familyPrice(catalog, f, now) }))} />
      </section>}
      {page && rest.length > 0 && <div className="mag-section"><PageSections page={{ ...page, sections: rest }} catalog={catalog} /></div>}
    </div>
  );
}
