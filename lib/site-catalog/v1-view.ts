/**
 * Cercle 3 (3.1) — la VUE v1 d'un catalogue v2. Le SITE lit `site_snapshot.v1` et `site_snapshot.v2`. Tout ce qui calcule un prix ou prend une commande (`Generation`, `selectPrice` de c0/,
 * gelé) ne connaît que la forme v1 ; il lit donc cette vue : le même document, privé des clés que seule la v2 porte (le document servi, lui, reste entier pour l'affichage).
 * Lecture tolérante (mandat EC 18/12, a-868bab / a-321388) : la vue v1 est celle du document SERVI, privé des familles mises de côté
 * (`set-aside.ts`) ; une photo d'origine qui a des dérivés n'est plus jugée sur sa taille (L1). Testé par `tests/nav/lecture-tolerante.test.mjs`.
 */
import { readTolerant, type TolerantRead } from "./set-aside";

export const SNAPSHOT_V2 = "site_snapshot.v2";
export const SNAPSHOT_V1 = "site_snapshot.v1";

type Obj = Record<string, unknown>;
const isObj = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);
const pick = (source: Obj, keys: readonly string[]): Obj => Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]));
const each = (value: unknown, map: (entry: Obj) => Obj): unknown => (Array.isArray(value) ? value.map((entry) => (isObj(entry) ? map(entry) : entry)) : value);

const ENVELOPE = ["contract_version", "publication_id", "projection_id", "catalogue_sequence", "as_of_utc", "generated_at_utc", "scope", "scope_key", "data_label", "basis_digest", "coverage",
  "categories", "families", "media_refs", "manifest_counts", "identity_registry", "payload_sha256"];
const CATEGORY = ["category_key", "name", "parent_category_key"];
const FAMILY = ["public_family_key", "slug", "name", "description_short", "description_long", "primary_category_key", "secondary_category_keys", "image_main_sha256", "axes", "items"];
const ITEM = ["public_item_key", "status", "variant_axes", "public_media_refs", "public_sell_price_windows"];
const WINDOW = ["rate_id", "valid_from_utc", "valid_until_utc", "quantity_min", "quantity_max", "unit_amount", "currency", "tax_basis_or_status", "offer_price_version_public"];
const MEDIA = ["sha256", "mime", "size"];

export function isV2(doc: unknown): boolean {
  return isObj(doc) && doc["contract_version"] === SNAPSHOT_V2;
}

/** Limite de la photo d'origine d'une image À DÉRIVÉS (contrat v2 : 30 Mo, `MAX_DOCUMENT_SIZE`) ; les dérivés et les images sans dérivé restent à 20 Mo (v1). */
const MAX_ORIGINAL_WITH_DERIVATIVES = 30 * 1024 * 1024;
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 1;

/**
 * Taille v1 d'un média v2 (L1, a-868bab) : ce que le SITE en sert. Sans dérivé : la taille de l'image (jugée à 20 Mo par la forme v1).
 * Avec dérivés : l'original n'est jamais servi, seule sa limite v2 (30 Mo) compte ; la taille v1 est alors celle du plus grand dérivé
 * (jugée à 20 Mo). Toute valeur fautive est rendue telle quelle pour que la forme v1 la refuse (`media.size`).
 */
function servedSize(media: Obj): unknown {
  const derivatives = Array.isArray(media["derivatives"]) ? media["derivatives"] : [];
  if (derivatives.length === 0) return media["size"];
  if (!isCount(media["size"]) || media["size"] > MAX_ORIGINAL_WITH_DERIVATIVES) return media["size"];
  let largest = 0;
  for (const derivative of derivatives) {
    const size = isObj(derivative) ? derivative["size"] : undefined;
    if (!isCount(size)) return size;
    largest = Math.max(largest, size);
  }
  return largest;
}

/** Projection v1 élément par élément (même position des familles et des médias) ; un document v1 (ou illisible) est rendu tel quel. */
function project<T>(doc: T): T {
  if (!isV2(doc)) return doc;
  const source = doc as unknown as Obj;
  const view = pick(source, ENVELOPE);
  view["contract_version"] = SNAPSHOT_V1;
  view["categories"] = each(source["categories"], (c) => pick(c, CATEGORY));
  view["families"] = each(source["families"], (f) => ({
    ...pick(f, FAMILY),
    items: each(f["items"], (i) => ({ ...pick(i, ITEM), public_sell_price_windows: each(i["public_sell_price_windows"], (w) => pick(w, WINDOW)) })),
  }));
  view["media_refs"] = each(source["media_refs"], (m) => ({ ...pick(m, MEDIA), size: servedSize(m) }));
  return view as unknown as T;
}

const reads = new WeakMap<object, TolerantRead>();

/**
 * Lecture tolérante d'un document (v1 ou v2) : le document servi (familles fautives mises de côté) et la liste des mises de côté,
 * ou `ok: false` (catalogue indisponible). Mémorisée par objet pour un document GELÉ (les documents vérifiés par `lib/site-db` le sont).
 */
export function tolerantRead(doc: unknown): TolerantRead {
  const frozen = isObj(doc) && Object.isFrozen(doc);
  const cached = frozen ? reads.get(doc as object) : undefined;
  if (cached !== undefined) return cached;
  const read = readTolerant(doc, (d) => project(d), [SNAPSHOT_V1, SNAPSHOT_V2]);
  if (frozen) reads.set(doc as object, read);
  return read;
}

/**
 * Le document v1 que lisent les prix, le panier, le devis et la commande : la vue v1 du document SERVI (familles mises de côté retirées).
 * Document illisible dans son ensemble : sa vue brute, que `new Generation` de C0 refuse (catalogue indisponible, jamais une autre génération).
 */
export function asV1<T>(doc: T): T {
  const read = tolerantRead(doc);
  return project(read.ok ? (read.doc as unknown as T) : doc);
}

/** Ce que le SITE sert comme octets d'un catalogue : sha256 → mime (v2 : dérivés, images sans dérivé, documents ; v1 : les media_refs). Même règle que `servedMedia` du contrat v2. */
export function servedIndex(doc: unknown): Map<string, { mime: string; size: number }> {
  const index = new Map<string, { mime: string; size: number }>();
  if (!isObj(doc)) return index;
  const add = (sha: unknown, mime: unknown, size: unknown) => {
    if (typeof sha === "string" && typeof mime === "string" && typeof size === "number" && !index.has(sha)) index.set(sha, { mime, size });
  };
  for (const media of Array.isArray(doc["media_refs"]) ? doc["media_refs"] : []) {
    if (!isObj(media)) continue;
    const derivatives = isV2(doc) && Array.isArray(media["derivatives"]) ? media["derivatives"] : [];
    if (derivatives.length === 0) add(media["sha256"], media["mime"], media["size"]);
    for (const derivative of derivatives) if (isObj(derivative)) add(derivative["sha256"], derivative["mime"], derivative["size"]);
  }
  if (isV2(doc)) {
    for (const family of Array.isArray(doc["families"]) ? doc["families"] : []) {
      for (const document of isObj(family) && Array.isArray(family["documents"]) ? family["documents"] : []) if (isObj(document)) add(document["sha256"], document["mime"], document["size"]);
    }
  }
  return index;
}
