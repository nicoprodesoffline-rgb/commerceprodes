/** Les réglages de vente servis, lus au serveur (même lecture que GET /api/site/commerce) ; en panne ou absents : « pas prêt », jamais une valeur devinée. */
import { getPool } from "@/lib/site-db/pool";
import { NOT_READY, publicCommerce, type PublicCommerce } from "./public";
import { readActiveCommerce } from "./store";

export async function activePublicCommerce(): Promise<PublicCommerce> {
  try {
    const stored = await readActiveCommerce(getPool());
    return publicCommerce(stored === null ? null : stored.document);
  } catch {
    return NOT_READY;
  }
}
