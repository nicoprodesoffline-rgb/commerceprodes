/**
 * Lecture tolérante d'une génération ACTIVE (arbitrages a-868bab / a-321388, règle Owner, DF-1844) : une famille non conforme
 * ne bloque pas la mise à jour du site ; elle est mise de côté, le reste est servi.
 *
 * Le juge reste la forme du contrat v1 gelé (`shapeProblem` de c0/, inchangé), appliquée à la vue v1 du document :
 * - unité mise de côté = la famille ENTIÈRE (règle family.*, item.*, window.*, ou média qu'elle référence par
 *   `image_main_sha256` ou `public_media_refs`) ; jamais un article ni une fenêtre seuls ;
 * - média fautif que personne ne référence : retiré, compté au journal, hors liste ;
 * - image de rubrique fautive : retirée, la rubrique servie sans elle (`image_sha256: null`), comptée au journal, hors liste ;
 * - médias que seules des familles écartées utilisaient : retirés ; ceux des catégories et des familles servies : gardés ;
 * - registre d'identité : intact (une clé remplacée par un article écarté reste « remplacée », jamais un prix) ;
 * - bloquent TOUT (`ok: false`, catalogue indisponible) : version inconnue, enveloppe, couverture, catégories,
 *   compteurs, registre, « families » ou « media_refs » qui ne sont pas des listes, zéro famille restante.
 * Le document reçu n'est jamais modifié ; aucun prix recalculé, rien d'inventé. La liste n'est transmise à personne
 * (ni ACK ni Factory : transport à convenir par avenant de contrat).
 */
import type { Json } from "../../c0/ts/src/jsonc";
import { isKey } from "../../c0/ts/src/identity";
import { shapeProblem } from "../../c0/ts/src/snapshot";

type Obj = Record<string, unknown>;
const isObj = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);

/** Entrée du contrat `site_events.publication.v1` §3 : `family_key` null seulement si la clé est illisible ; clés d'article lisibles, triées, uniques. */
export type SetAsideEntry = { family_key: string | null; public_item_keys: string[]; rule: string };
/** Média fautif retiré sans écarter de famille : `category` = image choisie d'une rubrique (la rubrique est servie sans elle), `none` = personne ne le référence. */
export type DroppedMedia = { sha256: string; rule: string; referenced_by: "category" | "none" };
export type TolerantRead =
  | { ok: true; doc: Obj; setAside: SetAsideEntry[]; droppedMedia: DroppedMedia[] }
  | { ok: false; rule: string };

/** SHA des médias qu'une famille référence, dans l'ordre : image principale, puis médias de ses articles. */
function familyRefs(family: unknown): string[] {
  if (!isObj(family)) return [];
  const refs: string[] = [];
  if (typeof family["image_main_sha256"] === "string") refs.push(family["image_main_sha256"]);
  for (const item of Array.isArray(family["items"]) ? family["items"] : []) {
    for (const ref of isObj(item) && Array.isArray(item["public_media_refs"]) ? item["public_media_refs"] : []) if (typeof ref === "string") refs.push(ref);
  }
  return refs;
}

function itemKeys(family: unknown): string[] {
  const items = isObj(family) && Array.isArray(family["items"]) ? family["items"] : [];
  const keys = items.flatMap((item) => (isObj(item) && isKey(item["public_item_key"], "item") ? [item["public_item_key"] as string] : []));
  return [...new Set(keys)].sort();
}

const shaOf = (media: unknown): string | null => (isObj(media) && typeof media["sha256"] === "string" ? media["sha256"] : null);

/**
 * `project` : la vue v1 d'un document (identité pour un v1) ; `versions` : versions de contrat lisibles.
 * Les familles et les médias de la vue sont à la même position que dans le document (projection élément par élément).
 */
export function readTolerant(doc: unknown, project: (doc: Obj) => Obj, versions: readonly string[]): TolerantRead {
  if (!isObj(doc) || typeof doc["contract_version"] !== "string" || !versions.includes(doc["contract_version"])) return { ok: false, rule: "contract_version" };
  const view = project(doc);
  if (shapeProblem(view as unknown as Json) === null) return { ok: true, doc, setAside: [], droppedMedia: [] };
  const families = view["families"];
  const media = view["media_refs"];
  if (!Array.isArray(families)) return { ok: false, rule: "families" };
  if (!Array.isArray(media)) return { ok: false, rule: "media_refs" };
  const skeleton: Obj = { ...view, families: [], media_refs: [] };
  const structural = shapeProblem(skeleton as unknown as Json);
  if (structural !== null) return { ok: false, rule: structural };

  const mediaRules = media.map((entry) => shapeProblem({ ...skeleton, media_refs: [entry] } as unknown as Json));
  const faultyBySha = new Map<string, string>();
  media.forEach((entry, j) => {
    const sha = shaOf(entry);
    const rule = mediaRules[j];
    if (sha !== null && rule !== null && rule !== undefined && !faultyBySha.has(sha)) faultyBySha.set(sha, rule);
  });

  const sourceFamilies = doc["families"] as unknown[];
  const kept: number[] = [];
  const setAside: SetAsideEntry[] = [];
  families.forEach((family, i) => {
    let rule = shapeProblem({ ...skeleton, families: [family] } as unknown as Json);
    if (rule === null) for (const ref of familyRefs(family)) { const bad = faultyBySha.get(ref); if (bad !== undefined) { rule = bad; break; } }
    if (rule === null) { kept.push(i); return; }
    const key = isObj(family) && isKey(family["public_family_key"], "family") ? (family["public_family_key"] as string) : null;
    setAside.push({ family_key: key, public_item_keys: itemKeys(family), rule });
  });
  if (kept.length === 0) return { ok: false, rule: "families.none_served" };
  // Contrat §3 : une entrée par famille. Deux familles écartées sous la même clé : clés d'article réunies (triées, uniques),
  // première règle en échec dans l'ordre du document. Les clés illisibles (null) restent chacune à part.
  const byKey = new Map<string, SetAsideEntry>();
  for (const entry of setAside.splice(0)) {
    const known = entry.family_key === null ? undefined : byKey.get(entry.family_key);
    if (known === undefined) {
      if (entry.family_key !== null) byKey.set(entry.family_key, entry);
      setAside.push(entry);
      continue;
    }
    known.public_item_keys = [...new Set([...known.public_item_keys, ...entry.public_item_keys])].sort();
  }

  const servedFamilies = kept.map((i) => sourceFamilies[i]);
  const used = new Set(servedFamilies.flatMap(familyRefs));
  const rubricImages = new Set<string>();
  for (const category of Array.isArray(doc["categories"]) ? doc["categories"] : []) {
    if (isObj(category) && typeof category["image_sha256"] === "string") rubricImages.add(category["image_sha256"]);
  }
  for (const sha of rubricImages) used.add(sha);
  const asideRefs = new Set(families.filter((_, i) => !kept.includes(i)).flatMap(familyRefs));
  const droppedMedia: DroppedMedia[] = [];
  const sourceMedia = doc["media_refs"] as unknown[];
  const servedMedia = sourceMedia.filter((entry, j) => {
    const sha = shaOf(entry);
    const rule = mediaRules[j];
    if (rule !== null && rule !== undefined) {
      // Comptée au journal : orpheline, ou image de rubrique (même si une famille écartée la référence aussi).
      if (sha === null || !asideRefs.has(sha) || rubricImages.has(sha)) droppedMedia.push({ sha256: sha ?? `#${j + 1}`, rule, referenced_by: sha !== null && rubricImages.has(sha) ? "category" : "none" });
      return false;
    }
    return sha === null || used.has(sha) || !asideRefs.has(sha);
  });

  // Une rubrique dont l'image est fautive n'y renvoie plus, quelle que soit la famille qui la partage (jamais un lien vers des octets non servis).
  const removedRubricImages = new Set([...faultyBySha.keys()].filter((sha) => rubricImages.has(sha)));
  const categories = removedRubricImages.size === 0 || !Array.isArray(doc["categories"]) ? doc["categories"]
    : doc["categories"].map((c) => (isObj(c) && typeof c["image_sha256"] === "string" && removedRubricImages.has(c["image_sha256"]) ? { ...c, image_sha256: null } : c));
  const served: Obj = { ...doc, categories, families: servedFamilies, media_refs: servedMedia };
  const residual = shapeProblem(project(served) as unknown as Json);
  if (residual !== null) return { ok: false, rule: residual };
  // Ordre du contrat : family_key croissant, null en dernier (tri stable : les null gardent l'ordre du document).
  setAside.sort((a, b) => (a.family_key === b.family_key ? 0 : a.family_key === null ? 1 : b.family_key === null ? -1 : a.family_key < b.family_key ? -1 : 1));
  return { ok: true, doc: served, setAside, droppedMedia };
}
