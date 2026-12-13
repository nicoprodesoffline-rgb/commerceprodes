import Link from "next/link";
import { CardPrice, type CatalogCardData } from "@/components/catalog/catalog-card";
import { ArrowIcon } from "@/components/catalog/listing-layout";
import { StudioOpen } from "@/components/catalog/studio-open";
import { count } from "@/components/site/format";
import { CompareButton, WishlistButton } from "@/components/site/list-buttons";
import { MediaImage } from "@/components/site/media-image";

/**
 * Vue G, index d'achat (spec 01 UX-C05 §5.6) : mêmes familles, même ordre, mêmes filtres que la galerie, en lignes alignées. Une ligne par famille, jamais
 * une ligne par variante. Nom et image mènent à la fiche ; « Choisir le modèle » ouvre le studio (01 §5.6), ou la fiche hors d'une liste qui en a un.
 * « Matière » : la caractéristique publique du produit (décision de Nico a-f055f9) ; colonne secondaire, repliée la première quand la place manque.
 */
export function CatalogIndex({ cards, label }: { cards: CatalogCardData[]; label: string }) {
  if (cards.length === 0) return null;
  return (
    <div className="cx-index" role="list" aria-label={label} data-testid="catalog-index">
      <div className="cx-indexhead" aria-hidden="true"><span /><span>Désignation</span><span className="cx-material">Matière</span><span>Configuration</span><span>Prix</span><span /><span /></div>
      {cards.map((c) => {
        const href = `/famille/${c.slug}`;
        return (
          <article key={c.slug} className="cx-indexrow" role="listitem" data-testid="family-card" data-slug={c.slug}>
            <Link href={href} tabIndex={-1} aria-hidden="true"><div className="cx-img"><MediaImage sha256={c.imageSha} alt="" width={160} /></div></Link>
            <div className="cx-index-title">
              <h3><Link href={href}>{c.name}</Link></h3>
              <span className="cx-small">{[c.category, `${count(c.models)} modèle${c.models > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}</span>
              {c.badge === "promo" && <span className="cx-offer-inline" data-testid="promo-badge">Offre sur certains modèles</span>}
              {c.badge === "new" && <span className="cx-offer-inline" data-testid="new-badge">Nouveau</span>}
              {c.ownRange && <span className="cx-own-inline">PRO-INTENS®</span>}
              {c.note && <span className="cx-small" data-testid="card-note">{c.note}</span>}
            </div>
            <div className="cx-material" data-testid="index-material">{c.material}</div>
            <div className="cx-axismeta">{c.configuration || "—"}</div>
            <CardPrice from={c.from} unpriced={c.unpriced} />
            <StudioOpen target={{ slug: c.slug, name: c.name, category: c.category }} className="cx-action">Choisir le modèle <ArrowIcon /><span className="sr-only"> : {c.name}</span></StudioOpen>
            <div className="cx-mini-actions" data-testid="card-actions">
              <WishlistButton slug={c.slug} name={c.name} variant="icon" />
              <CompareButton slug={c.slug} name={c.name} variant="icon" />
            </div>
          </article>
        );
      })}
    </div>
  );
}
