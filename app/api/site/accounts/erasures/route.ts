// Cercle C, PR 8 — GET /api/site/accounts/erasures (contrat site_account_erasure.v1) : route de la Factory vers le site, signée.
import { guarded } from "@/lib/site-ratelimit/machine-gate";
import { erasureOrdersHttp } from "@/lib/site-accounts/erasure-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return guarded(req.headers, () => erasureOrdersHttp(req));
}
