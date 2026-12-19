/** Q18-062 — les octets d'une image d'un aperçu de famille : seulement une empreinte que CE document cite, et seulement tant qu'il vit. */
import type { Pool } from "pg";
import { readPreview } from "@/lib/site-publish/preview-store";
import { previewMedia } from "@/lib/site-preview/family";

const HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff" };

export async function servePreviewMedia(pool: Pool, id: string, sha256: string): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404, headers: HEADERS });
  const media = previewMedia(await readPreview(pool, id)).find((m) => m.sha256 === sha256);
  if (!media) return notFound();
  const { rows } = await pool.query("SELECT bytes FROM site_media WHERE sha256 = $1", [sha256]);
  if (rows.length !== 1) return notFound();
  // Le type servi est celui du document signé ; celui gardé avec l'image n'est qu'indicatif (§4.6).
  return new Response(new Uint8Array(rows[0].bytes), { headers: { ...HEADERS, "content-type": media.mime } });
}
