import { createHash } from "node:crypto";
import type { Derivative, MediaView } from "../site-catalog/media-view";
import { money, price } from "@/components/site/format";
import { tierQuantity } from "@/lib/site-catalog/tier-text";
import { shortRef } from "@/lib/site-catalog/short-ref";
import type { UnpricedReason } from "@/lib/site-catalog/listing-price";

export type PdfBlock = "images" | "description" | "caracteristiques" | "prix" | "coordonnees";
export interface PdfLayout {
  blocks: PdfBlock[];
  font: "Helvetica";
  extra_photos: number;
  retention_days: number;
  contact: string | null;
}
export interface PdfPhoto {
  sha256: string;
  mime: string;
  size: number;
  load(): Promise<Uint8Array | null>;
}
/** Un palier tel que la fiche web le montre (`priceRows`, sans recalcul) : montant et base publiés, ou la raison de l'absence. */
export interface PdfPriceRow { quantity: string; amount: string | null; reference: string | null; status: string | null }
/** Une variante publiée : référence courte, axes montrés, conditionnement et lot X+Y tels que publiés, ses paliers. */
/** `characteristics` : ce qui distingue la variante (les caractéristiques communes à toutes sont celles de la fiche) ; absent quand rien ne la distingue. */
export interface PdfVariant { reference: string; label: string; pack: boolean; offer: string | null; rows: PdfPriceRow[]; state?: string; characteristics?: { label: string; value: string }[] }
export interface PdfInput {
  familyKey: string;
  name: string;
  /** Q18-012 : produit non créé — mention « non publié », aucune référence, et rien à la place d'un prix absent. */
  preview?: boolean;
  /** Texte long, imprimé dans la section « Description » (sans ce que le résumé répète). */
  description: string;
  characteristics: { label: string; value: string }[];
  /** « À partir de … » de `familyPrice` (même contrat que les cartes du site), ou `null`. */
  price: string | null;
  priceDay: string;
  layout: PdfLayout;
  photos: PdfPhoto[];
  /** V1 (maquette 09). Absents : la partie correspondante n'est pas imprimée. */
  summary?: string;
  crumbs?: string[];
  site?: string | null;
  variants?: PdfVariant[];
  /** Accessoires d'une famille mixte (« Accessoires compatibles »), jamais comptés ni mêlés aux variantes ; `label` = le nom de l'accessoire. */
  accessories?: PdfVariant[];
  unpriced?: UnpricedReason | null;
  delivery?: string | null;
  /** Q18-014 : bloc légal, lu dans sa propre clé de réglage. Absent ou vide : aucune partie « Informations légales ». */
  legal?: string | null;
}

type ViewRow = { selected: boolean; error_codes: string[]; unit_amount: string | null; tax_basis_or_status: string | null; quantity_min: number; quantity_max: number | null; reference_amount?: string | null };

/**
 * Une variante du PDF à partir de la projection de la fiche web (`buyBoxItem` + `priceRows`) : aucun montant calculé, seuls `unit_amount` et le prix barré
 * publié (`reference_amount`) sont imprimés, avec la base déclarée ; le libellé d'un palier non chiffré est celui de la grille web.
 */
export function pdfVariant(view: { public_item_key: string; axes: { label: string; value: string }[]; rows: readonly ViewRow[] }, pack: string | null, offer?: { paid_units: number; free_units: number }): PdfVariant {
  return {
    reference: shortRef(view.public_item_key),
    label: view.axes.map((a) => `${a.label} : ${a.value}`).join(" · "),
    pack: pack !== null,
    offer: offer ? `${offer.paid_units} acheté${offer.paid_units > 1 ? "s" : ""} + ${offer.free_units} offert${offer.free_units > 1 ? "s" : ""}` : null,
    rows: view.rows.map((r) => r.selected && r.unit_amount !== null
      ? { quantity: tierQuantity(r.quantity_min, r.quantity_max, pack), amount: price(r.unit_amount, r.tax_basis_or_status), reference: r.reference_amount ? money(r.reference_amount) : null, status: null }
      : { quantity: tierQuantity(r.quantity_min, r.quantity_max, pack), amount: null, reference: null, status: r.error_codes.includes("QUOTE_ONLY") ? "Prix sur devis" : "Prix sur demande" }),
  };
}

/** Le document actif a déjà passé la validation C0 v2. Aucun réglage de secours n'allume la fonction. */
export function pdfLayoutFromContent(doc: Record<string, unknown> | null): PdfLayout | null {
  return (doc?.pdf_layout as PdfLayout | null | undefined) ?? null;
}

// WinAnsi / Helvetica standard : NFC pour les accents décomposés, remplacement des glyphes absents.
const EXTRA_WINANSI = new Set(Array.from("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"));
export function printableText(value: string): string {
  return Array.from(value.normalize("NFC"), (c) => {
    const n = c.codePointAt(0)!;
    if (c === "\n") return c;
    if (c === "\t" || c === "\u202f" || c === "\u00a0") return " ";
    return (n >= 32 && n <= 126) || (n >= 160 && n <= 255) || EXTRA_WINANSI.has(c) ? c : "?";
  }).join("");
}

export function filename(name: string): string {
  const safe = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100).replace(/-+$/g, "");
  return `${safe || "fiche-produit"}.pdf`;
}

/** Principale puis photos de variantes, sans doublon. Aucun repli vers l'original. */
export function selectPhotos(family: { image_main_sha256: string; items: readonly { public_media_refs: string[] }[] }, views: Map<string, Pick<MediaView, "derivatives">>, extra: number): Derivative[] {
  const identities = [...new Set([family.image_main_sha256, ...family.items.flatMap(i => i.public_media_refs)])].slice(0, 1 + extra);
  const selected: Derivative[] = [];
  for (const identity of identities) {
    const derivatives = views.get(identity)?.derivatives ?? [];
    const supported = derivatives.filter(d => d.mime === "image/jpeg" || d.mime === "image/png");
    const candidates = [...(supported.length ? supported : derivatives)].sort((a, b) => a.width - b.width);
    const picked = candidates.find(d => d.width >= 1200) ?? candidates.at(-1);
    if (picked && !selected.some(d => d.sha256 === picked.sha256)) selected.push(picked);
  }
  return selected;
}

export function fingerprint(input: PdfInput, photoShas: readonly string[]): string {
  const has = (block: PdfBlock) => input.layout.blocks.includes(block);
  const printed = {
    family: input.familyKey, layout: input.layout, name: printableText(input.name),
    description: has("description") ? printableText(input.description) : null,
    characteristics: has("caracteristiques") ? input.characteristics.map(c => [printableText(c.label), printableText(c.value)]) : [],
    photos: has("images") ? photoShas : [],
    price: has("prix") && input.price ? printableText(input.price) : null,
    day: has("prix") && input.price ? input.priceDay : null,
    // V1 : tout ce que la mise en page imprime en plus (fil, site, résumé, variantes, conditions).
    // Les variantes y entrent toujours : prix masqué, leur nombre et la référence d'une variante unique restent imprimés (P2-2 PARCOURS).
    v1: [input.crumbs ?? [], input.site ?? null, has("description") ? input.summary ?? "" : null, input.variants ?? [],
      has("prix") ? [input.unpriced ?? null, input.delivery ?? null] : null,
      // Ajouté seulement quand il existe : sans lui, les fiches déjà gardées restent valables.
      ...(input.legal ? [printableText(input.legal)] : []),
      ...(input.accessories?.length ? [input.accessories] : [])],
  };
  return createHash("sha256").update(JSON.stringify(printed)).digest("hex");
}


/** Métadonnée de recherche : les photos non imprimées ne font jamais partie de la clé de la fiche. */
export function sourceFingerprint(input: PdfInput, truncated: boolean): string {
  return createHash("sha256").update(JSON.stringify([fingerprint(input, []), truncated ? null : compatiblePhotoShas(input).length])).digest("hex");
}

function compatiblePhotoShas(input: PdfInput): string[] {
  return input.layout.blocks.includes("images")
    ? input.photos.slice(0, 1 + input.layout.extra_photos).filter(p => p.mime === "image/jpeg" || p.mime === "image/png").map(p => p.sha256)
    : [];
}

export interface RetainedMetadata { fingerprint: string; source_fingerprint: string; photo_shas: string[] }

/** Une fiche tronquée garde son préfixe de photos ; changer une photo écartée ne renouvelle pas sa conservation. */
export function matchesRetained(input: PdfInput, row: RetainedMetadata): boolean {
  const current = compatiblePhotoShas(input);
  return row.fingerprint === fingerprint(input, row.photo_shas)
    && row.photo_shas.length <= current.length
    && row.photo_shas.every((sha, i) => sha === current[i])
    && (row.source_fingerprint === sourceFingerprint(input, true)
      || (row.photo_shas.length === current.length && row.source_fingerprint === sourceFingerprint(input, false)));
}
