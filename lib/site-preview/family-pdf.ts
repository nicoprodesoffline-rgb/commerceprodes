/**
 * Q18-012 — la fiche PDF d'un produit non créé (`site_content_preview_family_pdf.v1`, §4.7), dessinée par le moteur de la fiche publique : le document
 * signé, déjà validé à la réception, devient un `PdfInput`. Aucun catalogue, aucune référence ; les seuls prix sont les fenêtres du document valables à
 * l'instant du dessin, dans l'ordre reçu, en euros hors taxes. Aucun prix d'appel « À partir de » n'est choisi ici.
 */
import { familyPreview, previewFamily } from "./family";
import { COMMERCIAL_STATE_LABEL, commercialStateOf } from "@/lib/site-catalog/commercial-state";
import { lotValue } from "@/lib/site-catalog/conditionnement";
import { buyBoxItem } from "@/lib/site-catalog/family-lookup";
import { pdfVariant, type PdfInput, type PdfLayout } from "@/lib/site-pdf/model";
import { printablePhoto } from "@/lib/site-pdf/photo";
import { pdfSections } from "@/lib/site-pdf/variants";

export const FAMILY_PDF_VERSION = "site_content_preview_family_pdf.v1";

type Doc = Record<string, any>;
export type PreviewPdfReads = {
  /** `shop.legal_notice` du contenu servi : la seule lecture hors du document. */
  legal: string | null;
  site: string | null;
  readMedia: (sha256: string) => Promise<Uint8Array | null>;
  /** L'instant du dessin : il dit quelles fenêtres de prix sont valables. */
  nowUtc: string;
};

export function familyPreviewPdfInput(doc: Doc, reads: PreviewPdfReads): PdfInput {
  const view = familyPreview(doc);
  const { source, family } = previewFamily(doc);
  const windows = new Map<string, Doc[]>((source["items"] as Doc[]).map((i, n) => [`apercu-${n + 1}`, (i["price_windows"] ?? []) as Doc[]]));
  const layout = { ...(doc["pdf_layout"] as PdfLayout), blocks: [...doc["pdf_layout"]["blocks"]] } as PdfLayout;
  const now = Date.parse(reads.nowUtc);
  const variantOf = (item: (typeof family.items)[number]) => {
    const rows = windows.get(item.public_item_key)!
      .filter((w) => Date.parse(w["valid_from_utc"]) <= now && (w["valid_until_utc"] === null || now < Date.parse(w["valid_until_utc"])))
      .map((w) => ({ selected: true, error_codes: [], unit_amount: w["unit_amount"] as string, tax_basis_or_status: "HT", quantity_min: w["quantity_min"] as number, quantity_max: w["quantity_max"] as number | null }));
    const { axes } = buyBoxItem(family, item, { rowsOf: () => [] as never[], drawnOf: () => ({}) });
    const state = commercialStateOf(item);
    // Aucune référence : la clé locale ne sort jamais.
    return { ...pdfVariant({ public_item_key: item.public_item_key, axes, rows }, lotValue(item.variant_axes), item.pack), reference: "", ...(state ? { state: COMMERCIAL_STATE_LABEL[state] } : {}) };
  };
  const media = new Map<string, Doc>((doc["media"] as Doc[]).map((m) => [m["sha256"], m]));
  const shas = layout.blocks.includes("images") ? view.images.slice(0, 1 + layout.extra_photos).map((g) => g.sha256) : [];
  return {
    familyKey: "apercu", preview: true, name: view.name,
    summary: view.summary, description: view.longText,
    ...pdfSections(family, variantOf),
    price: null, unpriced: null,
    crumbs: [...view.categoryPath],
    site: reads.site,
    delivery: view.delivery,
    legal: reads.legal,
    priceDay: reads.nowUtc.slice(0, 10), layout,
    photos: shas.map((sha) => media.get(sha)!).map((m) => printablePhoto({ sha256: m["sha256"], mime: m["mime"], size: m["size"] }, () => reads.readMedia(m["sha256"]))),
  };
}
