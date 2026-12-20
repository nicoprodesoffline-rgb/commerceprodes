/**
 * Lecture de Familles publiées par adresse (slug) pour les favoris, le comparateur et les « récemment consultés » (API-33). Forme pure, testable sans serveur :
 * les slugs sont validés (jamais interprétés), dédoublonnés, bornés ; un slug inconnu n'est pas une erreur, il est rendu dans `missing` pour que le navigateur
 * purge sa mémoire. « Meilleur prix » = drapeau posé PAR LE SERVEUR sur le plus bas prix retenu (le navigateur ne compare aucun montant).
 */
import type { Family, Item } from "./catalog";
import type { CommercialState } from "./commercial-state";
import type { FamilyPrice } from "./listing";
import { splitAccessories } from "./variant-choice.ts";

/** Centimes entiers d'une chaîne Money C0 (même lecture que `listing.ts`, répétée ici pour que ce module reste importable sans résolution de chemin). */
const cents = (amount: string): bigint | null => {
  const m = /^(\d+)\.(\d{2})$/.exec(amount);
  return m ? BigInt(m[1]!) * 100n + BigInt(m[2]!) : null;
};

export const LOOKUP_MAX = 20;
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,119}$/;

export type LookedUp = {
  slug: string; name: string; description: string; category: string | null; imageSha: string | null;
  variantCount: number; reference: string | null; axes: string[]; priceText: string; best: boolean;
  single: { public_item_key: string; variant_axes: Record<string, string>; axes: { label: string; value: string }[] } | null;
};

export function parseSlugs(raw: string | null): string[] {
  const out: string[] = [];
  for (const part of (raw ?? "").split(",")) {
    const slug = part.trim();
    if (SLUG_RE.test(slug) && !out.includes(slug)) out.push(slug);
    if (out.length === LOOKUP_MAX) break;
  }
  return out;
}

export function lookUp(
  slugs: string[], familyBySlug: (slug: string) => Family | null | undefined, priceOf: (f: Family) => FamilyPrice,
  priceText: (p: FamilyPrice, f: Family) => string, categoryOf: (f: Family) => string | null,
): { found: LookedUp[]; missing: string[] } {
  const rows: { family: Family; price: FamilyPrice }[] = [];
  const missing: string[] = [];
  for (const slug of slugs) {
    const family = familyBySlug(slug);
    if (family) rows.push({ family, price: priceOf(family) }); else missing.push(slug);
  }
  const priced = rows.map((r) => (r.price ? cents(r.price.amount) : null)).filter((c): c is bigint => c !== null);
  const lowest = priced.length >= 2 ? priced.reduce((a, b) => (b < a ? b : a)) : null;
  const found = rows.map(({ family, price }) => {
    // Comme sur la fiche : les accessoires d'une famille mixte ne sont pas des variantes, et leurs axes ne décrivent pas le produit.
    const split = splitAccessories(family.axes.map((a) => ({ axis: a.axis_key, label: a.label, values: [] as string[] })), family.items);
    const only = split.items.length === 1 ? split.items[0]! : null;
    return {
      slug: family.slug, name: family.name, description: family.description_short, category: categoryOf(family),
      imageSha: family.image_main_sha256 || null, variantCount: split.items.length,
      reference: only ? only.public_item_key : null,
      single: only ? {
        public_item_key: only.public_item_key,
        variant_axes: only.variant_axes,
        axes: split.schema.map((a) => ({ label: a.label, value: only.variant_axes[a.axis] ?? "" })).filter((a) => a.value !== "rv-none"),
      } : null,
      axes: split.schema.map((a) => a.label), priceText: priceText(price, family),
      best: lowest !== null && price !== null && cents(price.amount) === lowest,
    };
  });
  return { found, missing };
}

/**
 * E7 (V5, 02 UX-C06 et UX-C13) : les articles d'une famille pour le comparateur par configuration et le studio, lus au serveur. Même projection que la fiche
 * (`buyBoxItem`, utilisée aussi par app/famille) : axes publiés montrés, images, pastille, paliers SELL retenus à l'instant serveur. S'y ajoutent les caractéristiques
 * publiques (B16) et le lot X+Y. Jamais une fenêtre de prix, un code fournisseur ou un champ interne ; aucune combinaison fabriquée. Pur : la route passe les
 * paliers, la pastille et la règle des libellés réservés.
 */
export const ITEMS_LOOKUP_MAX = 4;

type Shown = { label: string; value: string };
export type Drawn = { pastille?: string; teinte?: string; reflet?: string };

/** Un palier sans sa date de validité : le site ne publie jamais les dates d'une fenêtre de prix, encore moins une fin de promotion (C0 v2, 02 §9.2). */
export type DatelessRow<Row> = Omit<Row, "validity_label">;

/** Un article tel que la fiche le reçoit (`BuyBoxItem`). */
export type FamilyItemView<Row> = {
  public_item_key: string;
  variant_axes: Record<string, string>;
  axes: Shown[];
  image_sha256: string | null;
  own_image_sha256: string | null;
  rows: DatelessRow<Row>[];
  /** État commercial (lot E2) : posé seulement s'il n'est pas nul ; l'article n'a alors aucun palier, la fiche dit la mention et ouvre le devis, jamais le panier. */
  commercial_state?: CommercialState;
} & Drawn;

function dateless<Row>(row: Row): DatelessRow<Row> {
  const { validity_label: _dates, ...rest } = row as Row & { validity_label?: unknown };
  return rest as DatelessRow<Row>;
}

/**
 * Un article de la lecture E7 : la forme de la fiche, son lot X+Y s'il en a un (texte informatif, le prix reste celui du lot) et, quand la projection reçoit la
 * règle des libellés réservés, ses caractéristiques publiques (B16 : « champs publics seulement », décision de l'Owner du 13/12).
 */
export type FamilyItem<Row> = FamilyItemView<Row> & { characteristics?: Shown[]; pack?: { paid_units: number; free_units: number } };

export type FamilyItems<Row, Axis> = {
  slug: string;
  name: string;
  /** Résumé publié de la famille (Q18-025) ; absent s'il est vide. */
  summary?: string;
  image_sha256: string | null;
  /** Axes du sélecteur (`selectorAxes`) : avec `splitAccessories`, le client sépare le produit de ses accessoires comme la fiche. */
  schema: Axis[];
  /** La variante d'ouverture déterministe (`openingKey`) : produit principal, plus petit conditionnement. */
  opening_key: string | null;
  delivery_delay: string | null;
  items: FamilyItem<Row>[];
};

export type ItemProjection<Row> = { rowsOf: (item: Item) => Row[]; drawnOf: (item: Item) => Drawn; reserved?: (label: string) => boolean };

/** Les axes publiés d'un article, sans valeur vide ni « pas de valeur » (`rv-none`, même règle que `shownAxes`). */
const shownOf = (family: Family, item: Item): Shown[] =>
  family.axes.map((a) => ({ label: a.label, value: item.variant_axes[a.axis_key] ?? "" })).filter((a) => a.value !== "" && a.value !== "rv-none");

/** L'état commercial de l'article, tel que le catalogue l'a déjà lu (`commercialStateOf` dans catalog.ts : posé seulement s'il n'est pas nul). */
const stateOf = (item: Item): { commercial_state?: CommercialState } => (item.commercial_state ? { commercial_state: item.commercial_state } : {});

export function buyBoxItem<Row>(family: Family, item: Item, p: Pick<ItemProjection<Row>, "rowsOf" | "drawnOf">): FamilyItemView<Row> {
  return {
    public_item_key: item.public_item_key,
    variant_axes: { ...item.variant_axes }, // copie ordinaire (props d'un composant client), même si le catalogue en fait déjà une
    axes: shownOf(family, item),
    // Vignette (« ajouté au panier », accessoires) : C0 trie les images par empreinte (snapshot.ts:394-396), leur ordre ne veut rien dire ;
    // la vue principale de la famille d'abord quand la variante la porte, sinon sa première image.
    image_sha256: (family.image_main_sha256 && item.public_media_refs.includes(family.image_main_sha256) ? family.image_main_sha256 : item.public_media_refs[0]) ?? null,
    // L'image propre de la variante (celle qui n'est pas la vue principale de la famille), affichée quand on la choisit.
    own_image_sha256: item.public_media_refs.find((sha) => sha !== family.image_main_sha256) ?? null,
    rows: p.rowsOf(item).map(dateless),
    ...stateOf(item),
    ...p.drawnOf(item), // la nuance (et la teinte fine) viennent de la Factory ; le site ne devine rien
  };
}

/**
 * Caractéristiques publiques d'un article : celles de la famille, l'article l'emportant à libellé égal, puis les siennes ; sans libellé réservé ni valeur vide (B16).
 * Copies ordinaires : le parseur C0 rend des objets à prototype nul, que React refuse en props d'un composant client (P0 du 13/12, digest 4021152921).
 */
export function publicCharacteristics(family: Family, item: Item, reserved: (label: string) => boolean): Shown[] {
  const keep = (list: readonly Shown[] | undefined) => (list ?? []).filter((c) => !reserved(c.label) && c.value.trim() !== "").map((c) => ({ label: c.label, value: c.value }));
  const own = keep(item.characteristics);
  const out = keep(family.characteristics).map((c) => own.find((o) => o.label === c.label) ?? c);
  for (const c of own) if (!out.some((o) => o.label === c.label)) out.push(c);
  return out;
}

export function familyItems<Row, Axis>(family: Family, p: ItemProjection<Row> & { schema: Axis[]; openingKey: string | undefined }): FamilyItems<Row, Axis> {
  const delay = typeof family.delivery_delay === "string" ? family.delivery_delay.trim() : "";
  const summary = (family.description_short ?? "").trim();
  return {
    slug: family.slug,
    name: family.name,
    ...(summary ? { summary } : {}),
    image_sha256: family.image_main_sha256 || null,
    schema: p.schema,
    opening_key: p.openingKey ?? null,
    delivery_delay: delay || null,
    items: family.items.map((item) => ({
      ...buyBoxItem(family, item, p),
      ...(p.reserved ? { characteristics: publicCharacteristics(family, item, p.reserved) } : {}),
      ...(item.pack ? { pack: { paid_units: item.pack.paid_units, free_units: item.pack.free_units } } : {}),
    })),
  };
}

export function parseItemsSlugs(raw: string | null): string[] {
  return parseSlugs(raw).slice(0, ITEMS_LOOKUP_MAX);
}

/** Familles lues dans l'ordre demandé ; un slug inconnu n'est pas une erreur, il est rendu dans `missing`. */
export function lookUpItems<T>(slugs: string[], familyBySlug: (slug: string) => Family | null | undefined, read: (f: Family) => T): { found: T[]; missing: string[] } {
  const found: T[] = [];
  const missing: string[] = [];
  for (const slug of slugs) {
    const family = familyBySlug(slug);
    if (family) found.push(read(family)); else missing.push(slug);
  }
  return { found, missing };
}
