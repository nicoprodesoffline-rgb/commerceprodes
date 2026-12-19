// Cercle C, PR 8 — POST /api/site/accounts/erasures/ack (contrat site_account_erasure.v1) : route de la Factory vers le site, signée.
import { guarded } from "@/lib/site-ratelimit/machine-gate";
import { erasureAckHttp } from "@/lib/site-accounts/erasure-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  return guarded(req.headers, () => erasureAckHttp(req));
}
