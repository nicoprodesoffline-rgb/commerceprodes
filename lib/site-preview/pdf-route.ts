/** Q18-012 — GET /apercu/<id>/pdf : la fiche PDF d'un produit non créé, dessinée à la demande (aucun fichier gardé), 404 après expiration. */
import type { Pool } from "pg";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { MAX_PARALLEL, createPdfHandler, processPdfGate } from "@/lib/site-pdf/http";
import { buildFamilyPdf } from "@/lib/site-pdf/render";
import { readPreview } from "@/lib/site-publish/preview-store";
import { publicOrigin } from "@/lib/seo/seo";
import { getShopSettings } from "@/lib/site-shop/source";
import { FAMILY_PDF_VERSION, familyPreviewPdfInput } from "./family-pdf";

export function createPreviewPdfHandler(pool: () => Pool) {
  return createPdfHandler({
    resolve: async (id) => {
      const doc = await readPreview(pool(), id);
      if (doc === null || doc["contract_version"] !== FAMILY_PDF_VERSION) return null;
      const site = publicOrigin(process.env.SITE_PUBLIC_ORIGIN);
      return familyPreviewPdfInput(doc, {
        legal: (await getShopSettings()).legalNotice || null,
        site: site ? site.replace(/^https?:\/\//, "") : null,
        nowUtc: serverNowUtc(),
        readMedia: async (sha256) => {
          const { rows } = await pool().query("SELECT bytes FROM site_media WHERE sha256 = $1", [sha256]);
          return rows.length === 1 ? new Uint8Array(rows[0].bytes) : null;
        },
      });
    },
    document: async (input) => (await buildFamilyPdf(input)).bytes,
  }, MAX_PARALLEL, processPdfGate());
}
