// Q18-062 — GET /apercu/<id>/media/<sha> : image d'un aperçu de famille non créée (docs/contracts/c0_site_v2.md §4.6). `/media` ne sert que le publié.
import { getPool } from "@/lib/site-db/pool";
import { servePreviewMedia } from "@/lib/site-preview/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; sha256: string }> }) {
  const { id, sha256 } = await ctx.params;
  return servePreviewMedia(getPool(), id, sha256);
}
