/**
 * `ActiveGenerationSource` (W1/BC3) : sert la génération ACTIVE durable de la base SITE, lue par l'interface
 * BC2 `getActiveGeneration()` (`lib/site-db/generation.ts`, contrat docs/SITE_DB_SCHEMA.md), et ses médias
 * depuis `site_media`.
 *
 * - Aucune mémoire de processus comme VÉRITÉ : chaque appel interroge la base (sonde du pointeur et de la ligne de
 *   génération, W6-P). Le document n'est relu et reverifié que si la sonde change (voir `lib/site-db/generation.ts`) ;
 *   la validation C0 (`new Generation`) et l'index des médias sont mémorisés PAR OBJET document vérifié (WeakMap) :
 *   un document nouvellement lu est un nouvel objet, donc revalidé.
 * - `status: "UNSAFE"` (fail-closed BC2, `snapshot` nul) est remonté tel quel : `loadCatalog` refuse de servir.
 * - Lecture tolérante (mandat EC 18/12, a-868bab / a-321388) : une famille fautive est MISE DE CÔTÉ, le reste est servi
 *   (`tolerantRead`, `set-aside.ts`). Le document servi (gelé, inscrit comme vérifié) est la génération ACTIVE privée de ces
 *   familles ; il est passé à `new Generation(...)` (C0). Document illisible dans son ensemble ou zéro famille restante :
 *   jamais servi (`GENERATION_REFUSED`), et aucune autre génération ne le remplace. Journal : une ligne par génération
 *   (compte et motifs, aucune donnée). La liste reste en mémoire (`setAsideOfActive`), transmise à personne.
 * - Médias : seul un SHA déclaré par `media_refs` de la génération ACTIVE est servi ; les octets lus sont
 *   REVÉRIFIÉS (SHA-256 et taille = déclaration) avant d'être servis (docs/SITE_DB_SCHEMA.md, dette F-06 de
 *   BC2 : `UNSAFE` ne couvre pas les médias). Le `mime` servi est celui déclaré par `media_refs` (C0 §8.5),
 *   jamais celui de `site_media.mime` (indicatif).
 *
 * Serveur uniquement. Configuration de base invalide → `CatalogUnavailable("SITE_DB_CONFIG_INVALID")` ;
 * base injoignable → `CatalogUnavailable("SITE_DB_UNREACHABLE")` (jamais un catalogue vide « vert »).
 */
import { createHash } from "node:crypto";
import { Generation } from "@/c0/ts/src/business";
import type { Json } from "@/c0/ts/src/jsonc";
import type { Snapshot } from "@/c0/ts/src/snapshot";
import { deepFreeze, getActiveGeneration, type ActiveGeneration } from "@/lib/site-db/generation";
import { markVerified } from "@/lib/site-db/verified";
import { SiteDbConfigError, getPool } from "@/lib/site-db/pool";
import { asV1, servedIndex, tolerantRead } from "./v1-view";
import type { SetAsideEntry } from "./set-aside";
import { scheduleSetAsideEmission } from "./set-aside-emit";
import { CatalogUnavailable, type CatalogSource, type ServedGeneration, type ServedMedia } from "./source";

const SHA_RE = /^[0-9a-f]{64}$/;

/** Document SERVI par objet ACTIVE vérifié (clé = l'objet vérifié par BC2), accepté par `new Generation` de C0. */
const servedDocs = new WeakMap<object, object>();
/** Mises de côté de la génération ACTIVE servie, en mémoire (jamais dans l'ACK ni vers la Factory). */
let lastSetAside: { catalogue_sequence: number; set_aside: SetAsideEntry[] } | null = null;

/** Liste des familles mises de côté de la dernière génération ACTIVE servie, triée par family_key. */
export function setAsideOfActive(): { catalogue_sequence: number; set_aside: SetAsideEntry[] } | null {
  return lastSetAside;
}

const tally = (rules: string[]): string => {
  const counts = new Map<string, number>();
  for (const rule of rules) counts.set(rule, (counts.get(rule) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([rule, n]) => `${rule}×${n}`).join(", ");
};

/** Le document servi d'une génération ACTIVE vérifiée (mémorisé par objet), ou `CatalogUnavailable("GENERATION_REFUSED")`. */
function servedDoc(active: ActiveGeneration & { snapshot: object }): object {
  const known = servedDocs.get(active.snapshot);
  if (known !== undefined) return known;
  const read = tolerantRead(active.snapshot);
  if (!read.ok) throw new CatalogUnavailable("GENERATION_REFUSED", `génération ACTIVE ${active.catalogue_sequence} refusée (${read.rule})`);
  const doc = read.doc === (active.snapshot as unknown) ? active.snapshot : deepFreeze(read.doc);
  try {
    new Generation({ snapshot: asV1(doc as unknown as Json), status: "ACTIVE" });
  } catch (error) {
    throw new CatalogUnavailable("GENERATION_REFUSED", `génération ACTIVE ${active.catalogue_sequence} refusée par C0 (${(error as Error).message})`);
  }
  // Dérivé déterministe d'un document vérifié, gelé : mêmes garanties pour la réutilisation de la Generation (select-price).
  if (doc !== active.snapshot) markVerified(doc);
  const dropped = (label: string, by: "category" | "none"): string => {
    const rules = read.droppedMedia.filter((m) => m.referenced_by === by).map((m) => m.rule);
    return `, ${rules.length} ${label}${rules.length > 0 ? ` (${tally(rules)})` : ""}`;
  };
  if (read.setAside.length > 0 || read.droppedMedia.length > 0) {
    console.warn(`[site-catalog] génération ${active.catalogue_sequence} : ${read.setAside.length} famille(s) mise(s) de côté` +
      (read.setAside.length > 0 ? ` (${tally(read.setAside.map((s) => s.rule))})` : "") +
      dropped("image(s) de rubrique fautive(s) retirée(s), rubrique servie sans elle", "category") +
      dropped("média(s) non référencé(s) fautif(s) retiré(s)", "none"));
  }
  lastSetAside = { catalogue_sequence: active.catalogue_sequence, set_aside: read.setAside };
  servedDocs.set(active.snapshot, doc);
  return doc;
}
/** Index SHA -> déclaration de média, par objet document vérifié. */
const mediaIndex = new WeakMap<object, Map<string, { mime: string; size: number }>>();

function dbError(error: unknown): never {
  if (error instanceof SiteDbConfigError) throw new CatalogUnavailable("SITE_DB_CONFIG_INVALID", error.message);
  const code = typeof (error as { code?: unknown } | null)?.code === "string" ? (error as { code: string }).code : "ERROR";
  // Jamais le message brut (il peut citer l'URL de connexion) : seulement la classe d'erreur.
  throw new CatalogUnavailable("SITE_DB_UNREACHABLE", `base SITE injoignable ou requête refusée (code=${code})`);
}

export class ActiveGenerationSource implements CatalogSource {
  readonly kind = "db" as const;

  private async active(): Promise<ActiveGeneration | null> {
    try {
      return await getActiveGeneration(getPool());
    } catch (error) {
      if (error instanceof CatalogUnavailable) throw error;
      return dbError(error);
    }
  }

  async getGeneration(): Promise<ServedGeneration | null> {
    const active = await this.active();
    if (active === null) return null;
    if (active.status === "UNSAFE" || active.snapshot === null) {
      return { snapshot: null, status: "UNSAFE", catalogue_sequence: active.catalogue_sequence };
    }
    const snapshot = servedDoc({ ...active, snapshot: active.snapshot }) as unknown as Json;
    // Contrat site_events.publication.v1 §4 : la liste lue part vers la boîte d'envoi (éteint par défaut, une fois par contenu, jamais bloquant).
    const read = tolerantRead(active.snapshot);
    if (read.ok) scheduleSetAsideEmission(getPool, { catalogueSequence: active.catalogue_sequence, payloadSha256: active.payload_sha256, entries: read.setAside });
    return { snapshot, status: "ACTIVE", catalogue_sequence: active.catalogue_sequence };
  }

  async getMedia(sha256: string): Promise<ServedMedia | null> {
    if (!SHA_RE.test(sha256)) return null;
    const active = await this.active();
    if (active === null) throw new CatalogUnavailable("NO_ACTIVE_GENERATION", "Aucune génération ACTIVE servable");
    if (active.status === "UNSAFE" || active.snapshot === null) throw new CatalogUnavailable("CATALOG_UNSAFE", "génération ACTIVE non sûre (BC2)");
    const doc = servedDoc({ ...active, snapshot: active.snapshot });
    let index = mediaIndex.get(doc);
    if (index === undefined) {
      index = servedIndex(doc);   // document SERVI — v2 : les dérivés, les images sans dérivé et les documents ; v1 : les media_refs
      mediaIndex.set(doc, index);
    }
    const ref = index.get(sha256);
    if (ref === undefined) return null;
    let row: { bytes: Buffer } | undefined;
    try {
      ({ rows: [row] } = await getPool().query<{ bytes: Buffer }>("SELECT bytes FROM site_media WHERE sha256 = $1", [sha256]));
    } catch (error) {
      return dbError(error);
    }
    if (row === undefined) {
      console.error(`[site-catalog] média déclaré absent de site_media sha256=${sha256}`);
      return null;
    }
    const bytes = new Uint8Array(row.bytes);
    if (bytes.length !== ref.size || createHash("sha256").update(bytes).digest("hex") !== sha256) {
      console.error(`[site-catalog] média altéré refusé (SHA-256 ou taille ≠ media_refs) sha256=${sha256}`);
      return null;
    }
    return { bytes, mime: ref.mime };
  }
}
