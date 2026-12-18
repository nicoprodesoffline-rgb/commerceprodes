import type { PdfPhoto } from "./model";

/**
 * Q18-015 : les vignettes publiées par la Factory sont en WebP, que pdfkit ne sait pas lire. La fiche les convertit en JPEG (fond blanc) à la lecture, avec
 * `sharp` quand le serveur l'a (fourni par Next, non déclaré par le site) : sans lui, ou si la conversion échoue, la fiche sort sans image et le journal
 * dit le code seul. L'empreinte reste celle de la vignette publiée. JPEG et PNG passent tels quels.
 */
export function printablePhoto(derivative: { sha256: string; mime: string; size: number }, read: () => Promise<Uint8Array | null>,
  converter: () => Promise<typeof import("sharp")> = () => import("sharp")): PdfPhoto {
  const { sha256, mime, size } = derivative;
  if (mime !== "image/webp") return { sha256, mime, size, load: read };
  return { sha256, mime: "image/jpeg", size, load: async () => {
    const bytes = await read();
    if (!bytes) return null;
    let sharp;
    try { sharp = (await converter()).default; }
    catch { console.error("[site-pdf] PHOTO_CONVERTER_UNAVAILABLE"); return null; }
    try { return await sharp(bytes).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer(); }
    catch { console.error("[site-pdf] PHOTO_CONVERSION_FAILED"); return null; }
  } };
}
