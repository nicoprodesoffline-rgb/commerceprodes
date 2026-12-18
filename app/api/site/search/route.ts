import { navigationOf, SEARCH_MAX, searchFamilies } from "@/components/site/catalog-views";
import { price } from "@/components/site/format";
import { unpricedReasonLabel } from "@/lib/site-catalog/unpriced-label";
import { escapedJson as json } from "@/lib/site-catalog/json-response";
import { serverNowUtc } from "@/lib/site-catalog/clock";
import { familyPrice, familyUnpriced } from "@/lib/site-catalog/listing-price";
import { catalogOrNull } from "@/lib/site-catalog/page";
import { SUGGEST_MIN, categorySuggestionsOf, suggestionsOf } from "@/lib/site-catalog/suggest";
import { itemKeyFromInput } from "@/lib/site-catalog/short-ref";
import { clientAddress, createLimiter } from "@/lib/site-ratelimit/limiter";

const limiter = createLimiter({ limit: 120, windowMs: 60_000, maxKeys: 10_000 });

export const dynamic = "force-dynamic";

/**
 * Recherche instantanée (lecture seule, GET) : jusqu'à 6 Familles publiées (V5, 01 §2.3) dont le nom (ou la référence `PI-…`) correspond, avec leur image, leur catégorie et leur
 * prix « à partir de » TEL QUE LE SERVEUR LE RETIENT ; une référence exacte publiée mène à la fiche ouverte sur CET article. Et (V5, 01 §2.3) jusqu'à 5
 * rubriques du menu publié dont le chemin contient tous les mots, avec le total (`categories`, `categoriesTotal`) ; aucune pour une référence.
 * Aucune écriture, aucune donnée hors catalogue publié. Catalogue indisponible : 503, jamais une liste vide.
 */
export async function GET(req: Request) {
  const limit = limiter.take(clientAddress(req.headers), Date.now());
  if (!limit.ok) {
    const response = json({ results: [], limited: true }, 429);
    response.headers.set("retry-after", String(limit.retryAfterSeconds));
    return response;
  }
  const raw = (new URL(req.url).searchParams.get("q") ?? "").slice(0, SEARCH_MAX);
  const catalog = await catalogOrNull();
  if (catalog === null) return json({ results: [], total: 0, categories: [], categoriesTotal: 0, unavailable: true }, 503);
  if (raw.trim().length < SUGGEST_MIN) return json({ results: [], total: 0, categories: [], categoriesTotal: 0, query: raw });
  let now: string;
  try {
    now = serverNowUtc();
  } catch {
    return json({ results: [], total: 0, categories: [], categoriesTotal: 0, unavailable: true }, 503);
  }
  const found = searchFamilies(catalog, raw);
  const nav = navigationOf(catalog);
  const ref = itemKeyFromInput(raw);
  const exact = ref === null ? null : catalog.resolveItem(ref);
  const exactKey = exact !== null && exact.kind === "PUBLISHED" ? exact.item.public_item_key : null;
  const { categories, total: categoriesTotal } = ref === null ? categorySuggestionsOf(nav.menu, raw) : { categories: [], total: 0 };
  const results = suggestionsOf(
    found,
    (p, f) => (p === null ? unpricedReasonLabel(familyUnpriced(catalog, f, now)) : `À partir de ${price(p.amount, p.basis)}${p.pack ? ` · ${p.pack}` : ""}`),
    (f) => nav.node(nav.anchor(f.primary_category_key) ?? "")?.name ?? null,
    (f) => familyPrice(catalog, f, now),
    exactKey,
  );
  return json({ results, total: found.length, categories, categoriesTotal, query: raw });
}
