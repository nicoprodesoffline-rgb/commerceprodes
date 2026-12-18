import Link from "next/link";
import { FamilyCard } from "@/components/home/family-card";
import { CarouselRow } from "@/components/site/carousel-row";
import type { FamilyCardData } from "@/components/site/catalog-views";
import type { FamilyPrice } from "@/lib/site-catalog/listing";
import type { UnpricedReason } from "@/lib/site-catalog/listing-price";
import { isReservedLabel } from "@/lib/site-catalog/pastille";
import { visibleSectionItems } from "@/components/product/section-visibility";

export type ProductCharacteristic = { label: string; value: string };
export type ProductDocument = { label: string; href: string };
type ProductFamilyCard = FamilyCardData & { from: FamilyPrice; unpriced?: UnpricedReason | null };
type SectionItems<T> = { items?: readonly T[] | null };

const sectionClass = "mt-12 min-w-0 border-t border-line pt-8";
const headingClass = "mb-6 text-xl font-semibold text-ink sm:text-2xl";

export function ProductCharacteristics({ items }: SectionItems<ProductCharacteristic>) {
  const visible = visibleSectionItems(items?.filter((item) => !isReservedLabel(item.label))); // « Pastille » et « Teinte » dessinent la pastille : jamais une ligne de la fiche
  if (!visible) return null;
  return (
    <section aria-labelledby="characteristics-h" className={sectionClass}>
      <h2 id="characteristics-h" className={headingClass}>Caractéristiques</h2>
      <dl className="max-w-4xl text-sm">
        {visible.map((item, index) => (
          <div key={`${item.label}-${index}`} className="grid gap-1 border-b border-line py-4 sm:grid-cols-2 sm:gap-6">
            <dt className="font-medium">{item.label}</dt>
            <dd className="whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** `bare` : la liste seule, dans l'onglet « Documents » de la fiche (V5, 02 UX-C11) : l'onglet porte déjà le titre. */
export function ProductDocuments({ items, bare = false }: SectionItems<ProductDocument> & { bare?: boolean }) {
  const visible = visibleSectionItems(items);
  if (!visible) return null;
  const list = (
    <ul className="space-y-2">
      {visible.map((item, index) => (
        <li key={`${item.href}-${index}`}>
          <Link href={item.href} className="inline-flex min-h-[44px] items-center gap-2 text-signal underline underline-offset-4 [overflow-wrap:anywhere]"><span aria-hidden="true" className="rounded-[2px] border border-line px-1 text-[10px] font-semibold text-ink-2">PDF</span>{item.label}</Link>
        </li>
      ))}
    </ul>
  );
  if (bare) return list;
  return (
    <section aria-labelledby="documents-h" className={sectionClass}>
      <h2 id="documents-h" className={headingClass}>Documents</h2>
      <ul className="space-y-2">
        {visible.map((item, index) => (
          <li key={`${item.href}-${index}`}>
            <Link href={item.href} className="inline-flex min-h-[44px] items-center text-signal underline underline-offset-4 [overflow-wrap:anywhere]">{item.label}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProductRow({ items, title, id }: { items: readonly ProductFamilyCard[]; title: string; id: string }) {
  return (
    <section aria-labelledby={id} className={`${sectionClass} print:hidden`}>
      <h2 id={id} className={headingClass}>{title}</h2>
      <CarouselRow label={title}>
        {items.map((item) => <FamilyCard key={item.slug} data={item} from={item.from} unpriced={item.unpriced} />)}
      </CarouselRow>
    </section>
  );
}

export function RelatedProducts({ items }: SectionItems<ProductFamilyCard>) {
  const visible = visibleSectionItems(items);
  if (!visible) return null;
  return <ProductRow items={visible} title="Produits complémentaires" id="related-h" />; // V5, 02 UX-C11 §11.2
}

export function UpsellProducts({ items }: SectionItems<ProductFamilyCard>) {
  const visible = visibleSectionItems(items);
  if (!visible) return null;
  return <ProductRow items={visible} title="Autres gammes à découvrir" id="upsell-h" />; // V5, 02 UX-C11 §11.2
}
