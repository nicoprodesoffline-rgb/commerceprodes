import { axisValue, price } from "@/components/site/format";
import { ACCESSORY_AXIS, TYPE_AXIS, isShown, splitAccessories } from "@/lib/site-catalog/variant-choice";
import { catalogOrNull } from "@/lib/site-catalog/page";
import { familyPrice, familyUnpriced } from "@/lib/site-catalog/listing-price";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { mediaViews } from "@/lib/site-catalog/media-view";
import { cachedMedia } from "@/lib/site-catalog/media-cache";
import { getCatalogSource } from "@/lib/site-catalog/source";
import { lotValue } from "@/lib/site-catalog/conditionnement";
import { descriptionRest } from "@/lib/site-catalog/description";
import { buyBoxItem, publicCharacteristics } from "@/lib/site-catalog/family-lookup";
import { deliveryDelayText } from "@/lib/site-catalog/merchandising";
import { isReservedLabel } from "@/lib/site-catalog/pastille";
import { priceRows } from "@/lib/site-catalog/view";
import { categoryCrumbs } from "@/components/site/catalog-views";
import { publicOrigin } from "@/lib/seo/seo";
import { getActiveContentV2 } from "@/lib/site-content/v2-source";
import { getShopSettings } from "@/lib/site-shop/source";
import { pdfLayoutFromContent, pdfVariant, selectPhotos, type PdfInput } from "./model";
import { printablePhoto } from "./photo";

export async function resolveFamilyPdf(key: string): Promise<PdfInput | null> {
  // Aucune interprétation de chemin ni résolution par nom : comparaison exacte au catalogue servi.
  if (!key || key.length > 200) return null;
  const layout = pdfLayoutFromContent(await getActiveContentV2());
  if (!layout) return null;
  const catalog = await catalogOrNull();
  if (!catalog) throw new Error("CATALOG_UNAVAILABLE");
  const family = catalog.families.find(f => f.public_family_key === key);
  if (!family) return null;
  const instant = serverNowUtc();
  const from = familyPrice(catalog, family, instant);
  const source = await getCatalogSource();
  const selected = layout.blocks.includes("images") ? selectPhotos(family, mediaViews(catalog.c0Generation.snapshot), layout.extra_photos) : [];
  // Maquette 09 : mêmes projections que la fiche web (paliers `priceRows`, prix d'appel `familyPrice`, fil d'Ariane, référence courte) ; aucun montant calculé ici.
  const rowsOf = (item: (typeof family.items)[number]) => priceRows(catalog.c0Generation, item, instant);
  const variantOf = (item: (typeof family.items)[number]) => pdfVariant(buyBoxItem(family, item, { rowsOf, drawnOf: () => ({}) }), lotValue(item.variant_axes), item.pack);
  // Comme la fiche : les accessoires d'une famille mixte sont à part ; « Type » n'est plus écrit quand le produit n'a plus qu'un type.
  const split = splitAccessories((family.axes ?? []).map(a => ({ axis: a.axis_key, label: a.label, values: [] as string[] })), family.items);
  const typeHidden = split.accessories.length > 0 && !split.schema.some(a => a.axis === TYPE_AXIS)
    ? family.axes.find(a => a.axis_key === TYPE_AXIS)?.label : undefined;
  const labelOf = (label: string) => label.split(" · ").filter(part => typeHidden === undefined || !part.startsWith(`${typeHidden} : `)).join(" · ");
  // Le nom d'un accessoire, comme dans le tableau de la fiche (`family-buy-box`).
  const accessoryName = (item: (typeof family.items)[number]) => {
    const own = item.variant_axes[ACCESSORY_AXIS];
    if (isShown(own)) return axisValue(own);
    return ["Accessoire", ...Object.entries(item.variant_axes).filter(([k, v]) => k !== TYPE_AXIS && isShown(v)).map(([, v]) => axisValue(v))].join(" · ");
  };
  const site = publicOrigin(process.env.SITE_PUBLIC_ORIGIN);
  // Comme la fiche web : par variante, les caractéristiques de la famille, la variante l'emportant à libellé égal (`publicCharacteristics`). Communes à toutes les
  // variantes : dites une fois ; les autres sous leur variante.
  const perItem = split.items.map(item => publicCharacteristics(family, item, isReservedLabel));
  const common = perItem.length > 0
    ? perItem[0]!.filter(c => perItem.every(list => list.some(o => o.label === c.label && o.value === c.value)))
    : (family.characteristics ?? []).filter(c => !isReservedLabel(c.label) && c.value.trim() !== "").map(c => ({ label: c.label, value: c.value }));
  return {
    familyKey: key, name: family.name,
    summary: family.description_short ?? "",
    description: descriptionRest(family.description_short ?? "", family.description_long ?? ""),
    characteristics: common,
    price: from ? `À partir de ${price(from.amount, from.basis)}${from.pack ? ` · ${from.pack}` : ""}` : null,
    unpriced: from ? null : familyUnpriced(catalog, family, instant),
    variants: split.items.map((item, n) => {
      const built = variantOf(item);
      const variant = typeHidden === undefined ? built : { ...built, label: labelOf(built.label) };
      const own = perItem[n]!.filter(c => !common.some(o => o.label === c.label));
      return own.length > 0 ? { ...variant, characteristics: own } : variant;
    }),
    ...(split.accessories.length > 0 ? { accessories: split.accessories.map(item => ({ ...variantOf(item), label: accessoryName(item) })) } : {}),
    crumbs: categoryCrumbs(catalog, family.primary_category_key).map(c => c.label),
    site: site ? site.replace(/^https?:\/\//, "") : null,
    delivery: deliveryDelayText(family),
    // Q18-014 : le bloc légal publié (`shop.legal_notice`), texte littéral ; vide : la fiche n'en a pas.
    legal: (await getShopSettings()).legalNotice || null,
    priceDay: instant.slice(0, 10), layout,
    photos: selected.map(d => printablePhoto(d, async () => {
      // Le cache d'images existant peut répondre ; la génération PDF n'y ajoute aucun buffer.
      const media = cachedMedia(d.sha256) ?? await source.getMedia(d.sha256);
      return media?.mime === d.mime ? media.bytes : null;
    })),
  };
}
