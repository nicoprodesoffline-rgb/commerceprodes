// Q18-012 — GET /apercu/<id>/pdf (docs/contracts/c0_site_v2.md §4.7). La Factory le lit côté serveur et le sert sous sa propre route.
import { getPool } from "@/lib/site-db/pool";
import { createPreviewPdfHandler } from "@/lib/site-preview/pdf-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handle = createPreviewPdfHandler(getPool);

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(req, (await ctx.params).id);
}
