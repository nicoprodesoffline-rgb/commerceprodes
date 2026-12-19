import { serverNowUtc } from "@/lib/site-catalog/clock";
import { openingKey } from "@/lib/site-catalog/conditionnement";
import { familyItems, lookUpItems, parseItemsSlugs } from "@/lib/site-catalog/family-lookup";
import { escapedJson as json } from "@/lib/site-catalog/json-response";
import { catalogOrNull } from "@/lib/site-catalog/page";
import { drawnOf, isReservedLabel } from "@/lib/site-catalog/pastille";
import { priceRows, selectorAxes } from "@/lib/site-catalog/view";
import { clientAddress, createLimiter } from "@/lib/site-ratelimit/limiter";

const limiter = createLimiter({ limit: 120, windowMs: 60_000, maxKeys: 10_000 });

export const dynamic = "force-dynamic";

/**
 * Articles de familles publiées par adresse (lecture seule, GET ; E7, V5) : jusqu'à 4 slugs valides, dans l'ordre demandé, chacun avec son schéma d'axes, sa
 * variante d'ouverture, son délai et tous ses articles (axes montrés, images, pastille, paliers SELL retenus à l'instant serveur, lot X+Y, caractéristiques publiques :
 * décision de l'Owner du 13/12, « champs publics seulement », même filtre que la recherche).
 * Alimente le comparateur par configuration et le studio ; les prix d'une quantité restent ceux de l'aperçu (POST /api/site/cart/preview). Aucune donnée hors
 * catalogue publié ; catalogue indisponible : 503, jamais une liste vide.
 */
export async function GET(req: Request) {
  const limit = limiter.take(clientAddress(req.headers), Date.now());
  if (!limit.ok) {
    const response = json({ families: [], limited: true }, 429);
    response.headers.set("retry-after", String(limit.retryAfterSeconds));
    return response;
  }
  const slugs = parseItemsSlugs(new URL(req.url).searchParams.get("slugs"));
  const catalog = await catalogOrNull();
  if (catalog === null) return json({ families: [], missing: [], unavailable: true }, 503);
  let now: string;
  try {
    now = serverNowUtc();
  } catch {
    return json({ families: [], missing: [], unavailable: true }, 503);
  }
  const { found, missing } = lookUpItems(slugs, (s) => catalog.familyBySlug(s), (family) => {
    const schema = selectorAxes(family);
    return familyItems(family, {
      rowsOf: (item) => priceRows(catalog.c0Generation, item, now),
      drawnOf: (item) => drawnOf(item, family),
      reserved: isReservedLabel, // champs publics seulement (décision de l'Owner, 13/12) : ni Pastille, Teinte, Reflet, ni « Filtre : … »
      schema,
      openingKey: openingKey(family.items, schema, undefined),
    });
  });
  return json({ families: found, missing });
}
