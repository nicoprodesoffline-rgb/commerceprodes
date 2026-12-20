// Cercle 5 — GET /api/site/commerce : les réglages de vente lisibles par le navigateur (taux, livraison sur rendez-vous, marches à suivre, mention, version des CGV, séquence).
// Sans réglages reçus : { ready: false } et le site dit « la boutique n'est pas prête ». Jamais mis en cache : la séquence change quand la boutique change.
// Lecture en panne : 503 avec le même corps, comme les autres routes /api/site en panne ; le site dit la panne et propose « Réessayer » (P2-2 PARCOURS, accord EC 13/12).
import { getPool } from "@/lib/site-db/pool";
import { readActiveCommerce } from "@/lib/site-commerce/store";
import { NOT_READY, publicCommerce } from "@/lib/site-commerce/public";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  let body = NOT_READY as ReturnType<typeof publicCommerce>;
  let status = 200;
  try {
    const stored = await readActiveCommerce(getPool());
    body = publicCommerce(stored === null ? null : stored.document);
  } catch {
    body = NOT_READY;   // base absente ou configuration invalide : rien n'est deviné
    status = 503;
  }
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
