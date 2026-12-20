import Link from "next/link";
import { ArrowIcon } from "@/components/catalog/listing-layout";
import { StudioOpen } from "@/components/catalog/studio-open";
import { MediaImage } from "@/components/site/media-image";
import { basisLabel, count, money } from "@/components/site/format";
import { unpricedReasonLabel } from "@/lib/site-catalog/unpriced-label";
import { CompareButton, WishlistButton } from "@/components/site/list-buttons";
import type { Catalog, Family } from "@/lib/site-catalog/catalog";
import type { Navigation } from "@/lib/site-catalog/navigation";
import type { FamilyPrice } from "@/lib/site-catalog/listing";
import { familyUnpriced, type UnpricedReason } from "@/lib/site-catalog/listing-price";
import { valuesOf } from "@/lib/site-catalog/filters";
import { isPromoNow } from "@/lib/site-catalog/merchandising";
import { nextTierFrom, tierQuantity } from "@/lib/site-catalog/tier-text";
import { isReservedLabel } from "@/lib/site-catalog/pastille";
import { selectorAxes } from "@/lib/site-catalog/view";
import { ACCESSORY_AXIS, TYPE_AXIS, splitAccessories } from "@/lib/site-catalog/variant-choice";

/**
 * Carte E du catalogue V5 (spec 01 UX-C05 §5.4) : photo, sélection et comparaison sur la photo, rubrique et gamme propre, désignation, ligne des axes et
 * des accessoires, prix « à partir de » du produit (jamais d'un accessoire), seuil, conditionnement et minimum. Tout vient du catalogue servi :
 * aucun prix calculé, aucune remise inventée, aucune base fiscale écrite en dur (« HT » seulement quand la ligne le déclare).
 */
export type CatalogCardData = {
  slug: string;
  name: string;
  imageSha: string | null;
  category: string | null;
  ownRange: boolean;
  spec: string;
  /** La matière publiée du produit (décision de l'Owner a-f055f9) : colonne « Matière » de l'index G ; vide si aucune. */
  material: string;
  /** Les axes du produit (sans « Type » ni « Accessoire ») : colonne « Configuration » de l'index G. */
  configuration: string;
  models: number;
  badge: "promo" | "new" | null;
  from: FamilyPrice;
  unpriced: UnpricedReason | null;
  note?: string;
};

/** Les Items et axes du produit (sans « type » ni « accessoire »), et ses accessoires : la même séparation que la fiche. */
function productOf(family: Family) {
  const split = splitAccessories(selectorAxes(family), family.items);
  return { items: split.items, axes: split.schema.filter((a) => a.axis !== TYPE_AXIS && a.axis !== ACCESSORY_AXIS && a.values.length > 0), accessories: split.accessories.length };
}

const MATERIAL = "Matière";

function materialOf(family: Family, items: Family["items"]): string {
  if (isReservedLabel(MATERIAL)) return "";
  const values = valuesOf({ characteristics: family.characteristics ?? [], items }, MATERIAL).map((v) => v.trim()).filter(Boolean);
  const unique = [...new Set(values)];
  return unique.length <= 2 ? unique.join(" / ") : `${count(unique.length)} matières`;
}

export function catalogCardData(family: Family, ctx: { catalog: Catalog; nav: Navigation; now: string; novelties: ReadonlySet<string>; price: FamilyPrice; note?: string | undefined }): CatalogCardData {
  const product = productOf(family);
  const anchor = ctx.nav.anchor(family.primary_category_key);
  // Matière (décision de l'Owner a-f055f9, 01 §5.4 et §5.6) : la caractéristique publique « Matière » du produit et de ses modèles (jamais de ses accessoires), lue
  // comme la facette du même nom ; aucun libellé réservé (Pastille, Teinte, Reflet, « Filtre : … »), aucune valeur vide. Trois valeurs ou plus : leur nombre.
  const material = materialOf(family, product.items);
  const configuration = product.axes.map((a) => a.label).join(" · ");
  const spec = [material, configuration, product.accessories > 0 ? `${count(product.accessories)} accessoire${product.accessories > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
  return {
    slug: family.slug,
    name: family.name,
    imageSha: family.image_main_sha256 || null,
    category: anchor === null ? null : (ctx.nav.node(anchor)?.name ?? null),
    ownRange: family.own_range === true,
    spec,
    material,
    configuration,
    models: product.items.length,
    badge: isPromoNow(family, ctx.now) ? "promo" : ctx.novelties.has(family.slug) ? "new" : null,
    from: ctx.price,
    unpriced: ctx.price === null ? familyUnpriced(ctx.catalog, family, ctx.now) : null,
    ...(ctx.note ? { note: ctx.note } : {}),
  };
}

/** Le bloc prix d'une carte ou d'une ligne d'index. */
export function CardPrice({ from, unpriced }: Pick<CatalogCardData, "from" | "unpriced">) {
  if (from === null) {
    // Lot E2 (Q2 d'EC, 18/12) : un état commercial s'écrit seul, petite ligne vide ; « Sur devis » et « Prix non disponible » gardent leur petite ligne.
    const reason = unpriced ?? "QUOTE_ONLY";
    const pre = reason === "QUOTE_ONLY" ? "Tarif sur demande" : reason === "UNAVAILABLE" ? "Aucun prix en cours" : "";
    return (
      <div className="cx-price" data-testid="family-price">
        <span className="cx-pre">{pre}</span>
        <strong className="cx-text">{unpricedReasonLabel(reason)}</strong>
        <span className="cx-detail" />
      </div>
    );
  }
  // Q18-053 : le palier et le minimum s'écrivent comme sur la fiche (ils nomment ce qu'ils comptent) ; le conditionnement qu'ils disent n'est pas répété seul.
  const pack = from.pack ?? null;
  // En tête de ligne sur la carte : majuscule (« Dès … ») ; la fiche, au milieu d'une phrase, garde « dès ».
  const tier = from.threshold ? nextTierFrom(from.threshold, pack).replace(/^d/, "D") : "";
  const minimum = from.minimum ? `Min. ${tierQuantity(from.minimum, from.minimum, pack)}` : "";
  const detail = [tier, tier || minimum ? "" : (pack ?? ""), minimum].filter(Boolean).join(" · ");
  const basis = basisLabel(from.basis);
  return (
    <div className="cx-price" data-testid="family-price">
      <span className="cx-pre">À partir de{from.reference && <s data-testid="reference-price">{money(from.reference)}</s>}</span>
      <strong>{money(from.amount)}{basis && <> <small>{basis}</small></>}</strong>
      <span className="cx-detail" data-testid="family-price-detail">{detail}</span>
    </div>
  );
}

export function CatalogCard({ card, eager = false }: { card: CatalogCardData; eager?: boolean }) {
  const href = `/famille/${card.slug}`;
  return (
    <li className="cx-card" data-testid="family-card" data-slug={card.slug}>
      <Link href={href} className="cx-photo-link" tabIndex={-1} aria-hidden="true">
        <div className="cx-img"><MediaImage sha256={card.imageSha} alt="" width={320} eager={eager} /></div>
      </Link>
      <div className="cx-fav" data-testid="card-actions">
        <WishlistButton slug={card.slug} name={card.name} variant="icon" />
        <CompareButton slug={card.slug} name={card.name} variant="icon" />
      </div>
      {card.badge === "promo" && <span className="cx-offer" data-testid="promo-badge">Offre sur certains modèles</span>}
      {card.badge === "new" && <span className="cx-offer" data-testid="new-badge">Nouveau</span>}
      <div className="cx-card-body">
        <div className="cx-meta"><span>{card.category ?? ""}</span>{card.ownRange && <span>PRO-INTENS®</span>}</div>
        <h3><Link href={href}>{card.name}</Link></h3>
        <div className="cx-spec">{card.spec}{card.note && <>{card.spec ? " · " : ""}<span data-testid="card-note">{card.note}</span></>}</div>
        <div className="cx-card-price">
          <CardPrice from={card.from} unpriced={card.unpriced} />
          {/* 01 §5.4 : la flèche ronde ouvre le studio (dans une liste qui en a un), sinon la fiche. */}
          <StudioOpen target={{ slug: card.slug, name: card.name, category: card.category }} className="cx-action icon" label={`Aperçu d'achat : ${card.name}`}><ArrowIcon size={18} /></StudioOpen>
        </div>
      </div>
    </li>
  );
}

export function CatalogCards({ cards, label }: { cards: CatalogCardData[]; label: string }) {
  if (cards.length === 0) return null;
  return (
    <ul className="cx-cards" aria-label={label}>
      {cards.map((card, index) => <CatalogCard key={card.slug} card={card} eager={index < 4} />)}
    </ul>
  );
}
