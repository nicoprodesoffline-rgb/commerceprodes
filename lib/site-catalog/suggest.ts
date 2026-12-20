/** Suggestions de la recherche instantanée (T-T05, V5 01 §2.3) : forme pure, testable sans serveur. Les textes de prix sont formatés par le serveur (aucun calcul dans le navigateur). */
import type { Family } from "./catalog";
import type { FamilyPrice } from "./listing";

export const SUGGEST_MIN = 2;
/** Familles suggérées au plus (V5, 01 §2.3 : « produits (jusqu'à 6 exemples) »). */
export const SUGGEST_MAX = 6;
/** Catégories suggérées au plus (V5, 01 §2.3 : « jusqu'à 5 exemples ») ; le nombre total trouvé est aussi rendu. */
export const CATEGORY_SUGGEST_MAX = 5;

/** `href` : la fiche de la famille ; pour une référence exacte publiée, la fiche ouverte sur CET article (`?article=`), jamais sur une autre variante. */
export type Suggestion = { slug: string; name: string; category: string | null; imageSha: string | null; priceText: string; href: string };
/** `path` : les noms des rubriques au-dessus, de l'univers au parent (vide pour un univers) ; `href` : la page de la rubrique. */
export type CategorySuggestion = { key: string; name: string; path: string[]; href: string };

export function suggestionsOf(families: Family[], priceText: (p: FamilyPrice, f: Family) => string, categoryOf: (f: Family) => string | null, priceOf: (f: Family) => FamilyPrice, exactItemKey: string | null = null): Suggestion[] {
  return families.slice(0, SUGGEST_MAX).map((f) => ({
    slug: f.slug, name: f.name, category: categoryOf(f), imageSha: f.image_main_sha256 || null, priceText: priceText(priceOf(f), f),
    href: exactItemKey !== null && f.items.some((i) => i.public_item_key === exactItemKey) ? `/famille/${f.slug}?article=${encodeURIComponent(exactItemKey)}` : `/famille/${f.slug}`,
  }));
}

/** Pli de recherche : sans accents, sans casse, espaces réduits (comme la recherche des familles). */
const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr-FR").replace(/\s+/g, " ").trim();

type MenuNode = { key: string; name: string; children: readonly MenuNode[] };

/**
 * Rubriques suggérées : celles du MENU publié (rubriques masquées et vides exclues, comme la navigation), dans son ordre ; une rubrique est retenue si
 * chaque mot de la saisie figure dans son chemin complet (« Univers Catégorie Sous-catégorie »), sans accents ni casse. Au plus 5, et le total.
 */
export function categorySuggestionsOf(menu: readonly MenuNode[], raw: string): { categories: CategorySuggestion[]; total: number } {
  const words = fold(raw).split(" ").filter(Boolean);
  if (words.length === 0) return { categories: [], total: 0 };
  const found: CategorySuggestion[] = [];
  const walk = (nodes: readonly MenuNode[], path: string[]) => {
    for (const n of nodes) {
      const hay = fold([...path, n.name].join(" "));
      if (words.every((w) => hay.includes(w))) found.push({ key: n.key, name: n.name, path, href: `/categorie/${n.key}` });
      walk(n.children, [...path, n.name]);
    }
  };
  walk(menu, []);
  return { categories: found.slice(0, CATEGORY_SUGGEST_MAX), total: found.length };
}
