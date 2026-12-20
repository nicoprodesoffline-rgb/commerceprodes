/**
 * Projections d'affichage côté serveur sur le catalogue servi (aucune donnée hors DTO, aucun prix calculé,
 * aucun ordre inventé : l'ordre est celui du DTO, déjà normatif — C0 §8.1).
 */
import type { Catalog, Family } from "@/lib/site-catalog/catalog";
import { buildNavigation, type Navigation } from "@/lib/site-catalog/navigation";
import { characteristicsText } from "@/lib/site-catalog/merchandising";
import { itemKeyFromInput } from "@/lib/site-catalog/short-ref";
import { splitAccessories } from "@/lib/site-catalog/variant-choice";
import type { Crumb } from "@/components/layout/breadcrumbs";

const navigations = new WeakMap<Catalog, Navigation>();

/** Navigation (3 niveaux max, rubriques vides masquées) du catalogue servi, construite une fois par catalogue. */
export function navigationOf(catalog: Catalog): Navigation {
  let nav = navigations.get(catalog);
  if (!nav) {
    nav = buildNavigation(catalog.categories, catalog.families);
    navigations.set(catalog, nav);
  }
  return nav;
}

/** Fil d'Ariane de la catégorie `key` (ou de son ancêtre de niveau 3 si elle est plus profonde). Jamais plus de 3 maillons. */
export function categoryCrumbs(catalog: Catalog, key: string): Crumb[] {
  const nav = navigationOf(catalog);
  const anchor = nav.anchor(key);
  return anchor === null ? [] : nav.chain(anchor).map((c) => ({ label: c.name, href: `/categorie/${c.key}` }));
}

export type FamilyCardData = { slug: string; name: string; description: string; imageSha: string; variantCount: number };

export function familyCard(f: Family): FamilyCardData {
  // Comme sur la fiche : les accessoires d'une famille mixte ne sont pas des variantes.
  const { items } = splitAccessories((f.axes ?? []).map((a) => ({ axis: a.axis_key, values: [] as string[] })), f.items);
  return { slug: f.slug, name: f.name, description: f.description_short, imageSha: f.image_main_sha256, variantCount: items.length };
}

function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr-FR").replace(/\s+/g, " ").trim();
}

/** Écritures tenues pour égales par la recherche de mots : « 183 × 76 », « 183x76 » et « 183*76 » ; « mange-debout » et « mange debout » (les chiffres gardent leur tiret). */
const loose = (s: string): string =>
  fold(s)
    .replace(/(\d) ?(?:(?:mm|cm|m) ?)?[×x*] ?(?=\d)/g, "$1x")      // l'unité répétée avant le signe ne compte pas
    .replace(/(\dx\d+(?:,\d+)?) ?(?:mm|cm|m)(?![\p{L}\p{N}²³])/gu, "$1") // ni celle qui suit la dimension
    .replace(/(\d) (mm|cm|m)(?![\p{L}\p{N}²³])/gu, "$1$2")             // « 80 cm » comme « 80cm »
    .replace(/ø ?/g, "ø")
    .replace(/[’‘]/g, "'")
    .replace(/(?<=\p{L})-(?=\p{L})/gu, " ");

export const SEARCH_MAX = 100;

/**
 * Recherche simple côté serveur (aucun index externe) : chaque mot de la requête doit figurer dans le nom ou le
 * slug de la Famille (insensible à la casse et aux accents) ; une référence `PI-…` publiée, en clé longue ou en forme courte (`PI-000401`), trouve sa Famille ; la même forme sans article publié est cherchée dans les caractéristiques.
 * Ordre du DTO.
 */
export function searchFamilies(catalog: Catalog, raw: string): Family[] {
  const q = fold(raw.slice(0, SEARCH_MAX));
  if (q === "") return [];
  const ref = itemKeyFromInput(raw.replace(/[\s.,;:!?]+$/, "")); // une ponctuation de fin ne change pas la référence
  if (ref !== null) {
    const r = catalog.resolveItem(ref);
    if (r.kind === "PUBLISHED") return [r.family];
    // Q18-001 : une ancienne référence peut avoir la même forme ; sans article publié, elle se cherche entière dans les caractéristiques, avec ou sans tiret ou espace.
    const compact = (s: string) => s.replace(/[\s-]/g, "");
    const asked = compact(q.replace(/[\s.,;:!?]+$/, ""));
    return catalog.families.filter((f) => (fold(characteristicsText(f)).match(/(?<![a-z0-9])pi[\s-]*\d+(?![a-z0-9-]|[.,]\d)/g) ?? []).some((m) => compact(m) === asked));
  }
  const words = loose(q).split(" ");
  return catalog.families.filter((f) => {
    const hay = `${loose(f.name)} ${f.slug.replace(/-/g, " ")} ${loose(characteristicsText(f))}`;   // C02 : les caractéristiques se cherchent, sans s'afficher en tableau
    return words.every((w) => hay.includes(w));
  });
}
