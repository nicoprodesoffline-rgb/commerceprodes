/**
 * Variantes, accessoires et caractéristiques communes d'une fiche PDF : une seule préparation pour la fiche publiée (`source.ts`) et pour l'aperçu d'un
 * produit non créé (Q18-012, « un seul moteur »). Pure : l'appelant dit comment se lit une variante (paliers).
 */
import { axisValue } from "@/components/site/format";
import { ACCESSORY_AXIS, TYPE_AXIS, isShown, splitAccessories } from "@/lib/site-catalog/variant-choice";
import { publicCharacteristics } from "@/lib/site-catalog/family-lookup";
import { isReservedLabel } from "@/lib/site-catalog/pastille";
import type { Family, Item } from "@/lib/site-catalog/catalog";
import type { PdfInput, PdfVariant } from "./model";

export function pdfSections(family: Family, variantOf: (item: Item) => PdfVariant): Pick<PdfInput, "characteristics" | "variants" | "accessories"> {
  // Comme la fiche : les accessoires d'une famille mixte sont à part ; « Type » n'est plus écrit quand le produit n'a plus qu'un type.
  const split = splitAccessories((family.axes ?? []).map(a => ({ axis: a.axis_key, label: a.label, values: [] as string[] })), family.items);
  const typeHidden = split.accessories.length > 0 && !split.schema.some(a => a.axis === TYPE_AXIS)
    ? family.axes.find(a => a.axis_key === TYPE_AXIS)?.label : undefined;
  const labelOf = (label: string) => label.split(" · ").filter(part => typeHidden === undefined || !part.startsWith(`${typeHidden} : `)).join(" · ");
  // Le nom d'un accessoire, comme dans le tableau de la fiche (`family-buy-box`).
  const accessoryName = (item: Item) => {
    const own = item.variant_axes[ACCESSORY_AXIS];
    if (isShown(own)) return axisValue(own);
    return ["Accessoire", ...Object.entries(item.variant_axes).filter(([k, v]) => k !== TYPE_AXIS && isShown(v)).map(([, v]) => axisValue(v))].join(" · ");
  };
  // Comme la fiche web : par variante, les caractéristiques de la famille, la variante l'emportant à libellé égal (`publicCharacteristics`). Communes à toutes les
  // variantes : dites une fois ; les autres sous leur variante.
  const perItem = split.items.map(item => publicCharacteristics(family, item, isReservedLabel));
  const common = perItem.length > 0
    ? perItem[0]!.filter(c => perItem.every(list => list.some(o => o.label === c.label && o.value === c.value)))
    : (family.characteristics ?? []).filter(c => !isReservedLabel(c.label) && c.value.trim() !== "").map(c => ({ label: c.label, value: c.value }));
  return {
    characteristics: common,
    variants: split.items.map((item, n) => {
      const built = variantOf(item);
      const variant = typeHidden === undefined ? built : { ...built, label: labelOf(built.label) };
      const own = perItem[n]!.filter(c => !common.some(o => o.label === c.label));
      return own.length > 0 ? { ...variant, characteristics: own } : variant;
    }),
    ...(split.accessories.length > 0 ? { accessories: split.accessories.map(item => ({ ...variantOf(item), label: accessoryName(item) })) } : {}),
  };
}
