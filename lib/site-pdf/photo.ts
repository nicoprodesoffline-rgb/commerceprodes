import type { PdfPhoto } from "./model";

/**
 * Q18-015 : les vignettes publiées par la Factory sont en WebP, que pdfkit ne sait pas lire. La fiche les convertit en JPEG (fond blanc) à la lecture,
 * avec `sharp`, déjà fourni par Next. L'empreinte reste celle de la vignette publiée. JPEG et PNG passent tels quels.
 */
export function printablePhoto(derivative: { sha256: string; mime: string; size: number }, read: () => Promise<Uint8Array | null>): PdfPhoto {
  const { sha256, mime, size } = derivative;
  if (mime !== "image/webp") return { sha256, mime, size, load: read };
  return { sha256, mime: "image/jpeg", size, load: async () => {
    const bytes = await read();
    if (!bytes) return null;
    try {
      const { default: sharp } = await import("sharp");
      return await sharp(bytes).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
    } catch {
      console.error("[site-pdf] PHOTO_CONVERSION_UNAVAILABLE");
      return null;
    }
  } };
}
