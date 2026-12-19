/**
 * Q18-062 — aperçu d'une famille NON CRÉÉE (`site_content_preview_family.v1`, docs/contracts/c0_site_v2.md §4.6) : le document signé, déjà validé à la
 * réception, mis dans la forme que lit la fiche publiée (`FamilyBuyBox`, `Gallery`). Pur : aucune base, aucun catalogue, aucun prix, aucun lien. Les clés
 * d'article (`apercu-1`…) sont locales : jamais affichées, ni dans l'adresse, ni dans une mesure.
 */
import { buyBoxItem, publicCharacteristics } from "@/lib/site-catalog/family-lookup";
import { openingKey } from "@/lib/site-catalog/conditionnement";
import { deliveryDelayText } from "@/lib/site-catalog/merchandising";
import { descriptionRest } from "@/lib/site-catalog/description";
import { drawnOf, isReservedLabel } from "@/lib/site-catalog/pastille";
import { selectorAxes } from "@/lib/site-catalog/view";
import type { Family, Item } from "@/lib/site-catalog/catalog";
import type { PriceGridRow } from "@/components/product/price-grid";

export const FAMILY_PREVIEW_VERSION = "site_content_preview_family.v1";

export type FamilyPreviewMedia = { sha256: string; mime: string; size: number };

type Doc = Record<string, any>;

/** Les images citées par le document : les seules que la route d'aperçu sert. */
export function previewMedia(doc: Doc | null): FamilyPreviewMedia[] {
  return doc !== null && doc["contract_version"] === FAMILY_PREVIEW_VERSION && Array.isArray(doc["media"]) ? doc["media"] : [];
}

/** La famille du document dans la forme du catalogue : clés d'article locales, aucune référence publiée. */
export function previewFamily(doc: Doc): { source: Doc; family: Family; items: Item[] } {
  const source = doc["family"] as Doc;
  const characteristics = (list: unknown) => (Array.isArray(list) ? list.map((c: Doc) => ({ label: c["label"], value: c["value"] })) : []);
  const items = (source["items"] as Doc[]).map((i, n) => ({
    public_item_key: `apercu-${n + 1}`,
    variant_axes: { ...i["variant_axes"] },
    public_media_refs: [...i["media_refs"]],
    characteristics: characteristics(i["characteristics"]),
    ...(i["commercial_state"] ? { commercial_state: i["commercial_state"] } : {}),
    ...(i["pack"] ? { pack: { paid_units: i["pack"]["paid_units"], free_units: i["pack"]["free_units"] } } : {}),
  })) as unknown as Item[];
  const family = {
    name: source["name"],
    axes: (source["axes"] as Doc[]).map((a) => ({ axis_key: a["axis_key"], label: a["label"] })),
    image_main_sha256: source["image_main_sha256"] ?? "",
    characteristics: characteristics(source["characteristics"]),
    delivery_delay: source["delivery_delay"],
    items,
  } as unknown as Family;
  return { source, family, items };
}

export function familyPreview(doc: Doc) {
  const { source, family, items } = previewFamily(doc);

  const schema = selectorAxes(family);
  const shown = items.map((i) => ({
    ...buyBoxItem(family, i, { rowsOf: (): PriceGridRow[] => [], drawnOf: (x) => drawnOf(x, family) }),
    characteristics: publicCharacteristics(family, i, isReservedLabel),
  }));

  const images: { sha256: string; caption: string }[] = [];
  const add = (sha256: string, caption: string) => { if (sha256 && !images.some((g) => g.sha256 === sha256)) images.push({ sha256, caption }); };
  add(family.image_main_sha256, "Vue principale");
  for (const i of shown) for (const sha of items.find((x) => x.public_item_key === i.public_item_key)!.public_media_refs) add(sha, "Variante");

  const summary = (source["description_short"] ?? "") as string;
  return {
    name: source["name"] as string,
    summary,
    longText: descriptionRest(summary, (source["description_long"] ?? "") as string),
    categoryPath: source["category_path"] as string[],
    documents: (source["documents"] as Doc[]).map((d) => ({ label: d["label"] as string })),
    delivery: deliveryDelayText(family),
    schema,
    items: shown,
    openingKey: openingKey(shown, schema, undefined),
    images,
  };
}
