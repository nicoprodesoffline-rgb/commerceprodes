import { PdfDownload } from "@/components/product/pdf-download";
import { getActiveContentV2 } from "@/lib/site-content/v2-source";
import { pdfLayoutFromContent } from "@/lib/site-pdf/model";
import { deliveryDelayText, documentLinks, isPromoNow } from "@/lib/site-catalog/merchandising";
import { openingKey } from "@/lib/site-catalog/conditionnement";
import "@/components/product/product-sheet.css";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { FamilyCard } from "@/components/home/family-card";
import { onlineRequestClosed } from "@/components/checkout/closed-notice";
import { activePublicCommerce } from "@/lib/site-commerce/active-public";
import { paymentNote } from "@/lib/site-commerce/payment-note";
import { getShopSettings } from "@/lib/site-shop/source";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { drawnOf, isReservedLabel } from "@/lib/site-catalog/pastille";
import { FamilyBuyBox } from "@/components/product/family-buy-box";
import { Gallery, type GalleryImage } from "@/components/product/gallery";
import { mediaViews } from "@/lib/site-catalog/media-view";
import { ProductDocuments, RelatedProducts, UpsellProducts } from "@/components/product/product-sections";
import { categoryCrumbs, familyCard, navigationOf } from "@/components/site/catalog-views";
import { CompareButton, WishlistButton } from "@/components/site/list-buttons";
import { RecentlyViewed } from "@/components/site/selection-views";
import { CarouselRow } from "@/components/site/carousel-row";
import { axesText } from "@/components/site/format";
import { buyBoxItem, publicCharacteristics } from "@/lib/site-catalog/family-lookup";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { familyPrice, familyUnpriced } from "@/lib/site-catalog/listing-price";
import type { Family } from "@/lib/site-catalog/catalog";
import { catalogForPage } from "@/lib/site-catalog/page";
import { descriptionRest } from "@/lib/site-catalog/description";
import { shortRef } from "@/lib/site-catalog/short-ref";
import { priceRows, selectorAxes } from "@/lib/site-catalog/view";
import { getEditorialSet } from "@/lib/site-content/source";
import { relatedFamilies } from "@/lib/site-content/merchandising";
import { absolute, familyByOldAddress, familyPath, jsonLdText, productJsonLd, publicOrigin } from "@/lib/seo/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const catalog = await catalogForPage();
  const family = catalog.familyBySlug(slug);
  if (!family) return { title: "Produit introuvable" };
  // 3.13 / 3.19 (S01, S02, S11) : titre et description de référencement validés (catalogue v2), sinon le nom ; adresse canonique.
  const seo = family as typeof family & { seo_title?: string | null; seo_description?: string | null };
  const canonical = absolute(publicOrigin(process.env.SITE_PUBLIC_ORIGIN), familyPath(family.slug));
  return {
    title: seo.seo_title || family.name,
    ...(seo.seo_description ? { description: seo.seo_description } : {}),
    ...(canonical ? { alternates: { canonical } } : {}),
  };
}

/**
 * Fiche Famille-first (UX-P08/UX-P10, DA §1.3) : image principale de la Famille, nom, descriptions, puis la variante
 * (axes du DTO, combinaisons publiées seulement), sa référence `PI-…` (C0 §16.3 : affichée telle quelle), ses paliers
 * SELL sélectionnés par C0 à l'instant serveur. Tout vient du DTO de la génération servie.
 */
export default async function FamilyPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ article?: string | string[]; quantite?: string | string[] }> }) {
  const { slug } = await params;
  const { article, quantite } = await searchParams;
  // Le script de données structurées porte le nonce de la requête (CSP : aucun script en ligne sans nonce).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const catalog = await catalogForPage();
  const family = catalog.familyBySlug(slug);
  if (!family) {
    // 3.18 (S06, S07) : une adresse publiée reste valable — une ancienne adresse mène, en un seul saut permanent, à l'actuelle.
    const moved = familyByOldAddress(catalog.families, slug);
    if (moved) permanentRedirect(familyPath(moved.slug));
    notFound();
  }
  const pdfLayout = pdfLayoutFromContent(await getActiveContentV2());
  const instant = serverNowUtc();
  // Axes montrés sans « pas de valeur » (option, accessoire), image propre de la variante (3.6), paliers à l'instant serveur, pastille de la Factory : la même
  // projection que la lecture des articles du comparateur et du studio (E7, /api/site/families/items).
  // B16 (décision de l'Owner du 13/12, « champs publics seulement ») : chaque article porte ses caractéristiques publiques, même filtre que la recherche.
  const items = family.items.map((i) => ({
    ...buyBoxItem(family, i, { rowsOf: (x) => priceRows(catalog.c0Generation, x, instant), drawnOf: (x) => drawnOf(x, family) }),
    characteristics: publicCharacteristics(family, i, isReservedLabel),
  }));
  const preselected = typeof article === "string" && items.some((i) => i.public_item_key === article) ? article : undefined;
  const schema = selectorAxes(family);
  // Revue BC3 F-06 : une référence demandée mais non portée par cette Famille n'est jamais remplacée en silence.
  let notice: { text: string; link?: { href: string; label: string } } | null = null;
  if (typeof article === "string" && preselected === undefined) {
    const shown = shortRef(article.slice(0, 40));
    const r = /^PI-[0-9A-HJKMNP-TV-Z]{9}$/.test(article) ? catalog.resolveItem(article) : ({ kind: "ABSENT" } as const);
    if (r.kind === "SUPERSEDED") notice = { text: `La référence ${shown} a été remplacée.`, link: { href: `/article/${r.superseded_by}`, label: `Voir la nouvelle référence ${shortRef(r.superseded_by)}` } };
    else if (r.kind === "RETIRED") notice = { text: `La référence ${shown} a été retirée du catalogue et n'est plus proposée.` };
    else if (r.kind === "PUBLISHED") notice = { text: `La référence ${shown} correspond à un autre produit (${r.family.name}).`, link: { href: `/article/${article}`, label: "Voir cette référence" } };
    else notice = { text: `La référence ${shown} est inconnue du catalogue actuel.` };
  }

  // 3.3 / 3.4 : les versions réduites, le texte alternatif et le nom lisible des images de la fiche (catalogue v2 seulement).
  const views = mediaViews(catalog.c0Generation.snapshot);
  const images: GalleryImage[] = [{ sha256: family.image_main_sha256, caption: "Vue principale", view: views.get(family.image_main_sha256) ?? null }];
  for (const i of items) {
    for (const sha of family.items.find((x) => x.public_item_key === i.public_item_key)!.public_media_refs) {
      if (!images.some((g) => g.sha256 === sha)) images.push({ sha256: sha, caption: `Variante ${axesText(i.axes)}`, view: views.get(sha) ?? null });
    }
  }
  // Rubriques navigables uniquement (un niveau 4+ est rattaché à son ancêtre de niveau 3), sans doublon ni la principale.
  const nav = navigationOf(catalog);
  const primaryAnchor = nav.anchor(family.primary_category_key);
  const secondary = [...new Set(family.secondary_category_keys.map((k) => nav.anchor(k)))]
    .filter((k): k is string => k !== null && k !== primaryAnchor)
    .map((k) => nav.node(k))
    .filter((c): c is NonNullable<typeof c> => c !== null);

  const byKey = new Map(catalog.families.map(f => [f.public_family_key, f]));
  const relations = relatedFamilies(await getEditorialSet(), family.public_family_key, new Set(byKey.keys()));
  // Lot E2 : une carte sans prix dit sa raison (« Prix sur demande », « Sur devis », « Temporairement indisponible », « Prix non disponible »).
  const priced = (f: Family) => { const from = familyPrice(catalog, f, instant); return { ...familyCard(f), from, unpriced: from === null ? familyUnpriced(catalog, f, instant) : null }; };
  const cards = (keys: string[]) => keys.map(key => byKey.get(key)!).map(priced);
  const complementaryCards = cards(relations.complementary);
  const upsellCards = cards(relations.upsell);
  const shown = new Set([...relations.complementary, ...relations.upsell]);
  // « Produits similaires » : voisins de la catégorie, EN SECOURS seulement (Owner, 53e série) : quand la liste « similaires » validée
  // (relations UPSELL) est vide. Les complémentaires ne comptent pas. Hors familles déjà affichées (ordre du DTO), 8 au plus.
  const similar = relations.upsell.length > 0 ? [] : catalog.families.filter((f) => f.slug !== family.slug && !shown.has(f.public_family_key) && f.primary_category_key === family.primary_category_key).slice(0, 8);
  const similarCards = similar.map(priced);
  // Le texte court est dans l'intro (02 §7.1) ; l'onglet « Description » ne reprend pas ce qu'il répète.
  const delivery = deliveryDelayText(family);
  const longText = descriptionRest(family.description_short ?? "", family.description_long ?? "");
  const crumbs = [{ label: "Accueil", href: "/" }, ...categoryCrumbs(catalog, family.primary_category_key), { label: family.name }];
  // Données structurées (3.19, S11) : Produit (nom, image, prix de la première tranche, devise) et fil d'Ariane ; texte échappé.
  const from = familyPrice(catalog, family, instant);
  const breadcrumbLd = jsonLdText(productJsonLd({
    origin: publicOrigin(process.env.SITE_PUBLIC_ORIGIN), name: family.name, slug: family.slug, description: family.description_short,
    imageSha256: family.image_main_sha256, price: from?.amount ?? null, taxBasis: from?.basis ?? null, crumbs,
  }));
  const documents = documentLinks(family);
  // 02 UX-C11 : onglets Description et Documents, seulement s'ils ont un contenu ; l'onglet Caractéristiques suit la variante choisie (FamilyBuyBox).
  const tabs = [
    ...(longText !== "" ? [{ id: "description", label: "Description", content: <p className="max-w-[95ch] whitespace-pre-line leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{longText}</p> }] : []),
    ...(documents.length > 0 ? [{ id: "documents", label: "Documents", content: <ProductDocuments items={documents} bare /> }] : []),
  ];
  // Q18-018 : les moyens de paiement, seulement quand on peut commander (réglages publiés, demande ouverte, hors maintenance).
  const open = !onlineRequestClosed() && !(await getShopSettings()).maintenance.active;
  const payment = paymentNote(open ? await activePublicCommerce() : { ready: false }, open, items);
  // Aucun bouton fixe sur mobile (01 UX-C01, décision EC du 13/12) : pas d'espace réservé en bas de page.
  return (
    <div className="min-w-0">
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: breadcrumbLd }} />
      <Breadcrumbs items={crumbs} />
      <FamilyBuyBox
        familyName={family.name}
        familySlug={family.slug}
        badge={isPromoNow(family, instant) && <span className="inline-block bg-brand px-2 py-1 text-[10px] font-[650] uppercase leading-none tracking-[.06em] text-white" data-testid="promo-badge">Promo</span>}
        description={family.description_short}
        schema={schema}
        items={items}
        initialKey={openingKey(items, schema, preselected)}
        initialQuantity={typeof quantite === "string" ? quantite : undefined}
        gallery={<Gallery familyName={family.name} images={images} />}
        notice={notice && (
          <div role="status" className="mb-6 border border-caution bg-white p-4 text-sm" data-testid="article-notice">
            <p className="font-semibold">{notice.text}</p>
            <p className="mt-1 text-ink-2">Nous affichons une autre variante de ce produit. Vérifiez la référence avant de l’ajouter au panier.</p>
            {notice.link && (
              <Link href={notice.link.href} className="mt-1 inline-flex min-h-[44px] items-center font-medium underline">{notice.link.label}</Link>
            )}
          </div>
        )}
        actions={
          <>
            <Link href={`/contact?produit=${family.slug}#nous-ecrire`} className="inline-flex min-h-[44px] -my-[5px] items-center gap-1.5 text-xs font-semibold text-ink hover:text-brand" data-testid="ask-about-product">Une question ? <span aria-hidden="true">→</span></Link>
          </>
        }
        sheetActions={
          <>
            <PdfDownload familyKey={family.public_family_key} layout={pdfLayout} />
            <WishlistButton slug={family.slug} name={family.name} variant="action" />
            <CompareButton slug={family.slug} name={family.name} variant="action" />
          </>
        }
        delivery={delivery && <p className="text-sm" data-testid="delivery-delay">{delivery}</p>}
        tabs={tabs}
      >
        {payment && <p className="text-xs text-ink-2 [overflow-wrap:anywhere] print:hidden" data-testid="payment-note">{payment}</p>}
        {secondary.length > 0 && (
          <p className="text-sm text-ink-2 [&_a]:inline-flex [&_a]:min-h-[44px] [&_a]:items-center" data-testid="secondary-categories">
            Également dans :{" "}
            {secondary.map((c, n) => (
              <span key={c.key}>
                {n > 0 && ", "}
                <Link href={`/categorie/${c.key}`} className="underline">{c.name}</Link>
              </span>
            ))}
          </p>
        )}
      </FamilyBuyBox>
      <p className="mt-8 flex flex-wrap items-center gap-x-3 border-t border-line pt-4 text-sm print:hidden" data-testid="pdp-support">
        <span>Une question sur ce produit ?</span>
        <Link href={`/contact?produit=${family.slug}#nous-ecrire`} className="inline-flex min-h-[44px] items-center font-medium underline">Contacter PRODES →</Link>
      </p>
      <RelatedProducts items={complementaryCards} />
      <UpsellProducts items={upsellCards} />
      {similar.length > 0 && (
        <section aria-labelledby="similar-h" className="mt-12 min-w-0 border-t border-line pt-8 print:hidden" data-testid="similar-families">
          <h2 id="similar-h" className="mb-6 text-xl font-semibold sm:text-2xl">Produits similaires</h2>
          <CarouselRow label="Produits similaires">
            {similarCards.map((f) => <FamilyCard key={f.slug} data={f} from={f.from} unpriced={f.unpriced} />)}
          </CarouselRow>
        </section>
      )}
      <div className="print:hidden"><RecentlyViewed slug={family.slug} /></div>
    </div>
  );
}
