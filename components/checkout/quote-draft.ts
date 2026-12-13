"use client";

/**
 * Brouillon de demande de devis (V5, 03 UX-C16), DISTINCT du panier : copie contrôlée de lignes exactes venues de la fiche ou du panier,
 * plus des références indicatives (familles, sans prix ni quantité). Le panier n'est jamais lu ni modifié ici.
 * Stockage : `sessionStorage` de l'onglet (survit au rechargement et à la navigation, pas aux autres onglets ouverts ensuite) ; refusé → mémoire de la page.
 * Rien d'autre que l'identité des lignes, leur quantité, leurs libellés d'affichage et la génération vue n'est gardé : aucun prix, aucune coordonnée,
 * aucun message (le besoin saisi reste dans l'état du formulaire). Les prix viennent toujours de l'aperçu serveur ; l'envoi revalide tout.
 */
import { useSyncExternalStore } from "react";
import { isDraftLine, lineIdentity, type DraftLine } from "@/components/cart/cart-provider";

export const QUOTE_DRAFT_KEY = "prodes:quote-draft:v1";
const EVENT = "prodes:quote-draft";
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;

/** Référence indicative : une famille citée en exemple, jamais transformée en article ni chiffrée. */
export type QuoteRef = { family_slug: string; family_name: string };
export type QuoteDraft = { ack_sequence: number | null; lines: DraftLine[]; refs: QuoteRef[] };

export const EMPTY_QUOTE_DRAFT: QuoteDraft = Object.freeze({ ack_sequence: null, lines: [], refs: [] }) as QuoteDraft;

function isRef(x: unknown): x is QuoteRef {
  const r = x as Record<string, unknown> | null;
  return !!r && typeof r.family_slug === "string" && SLUG.test(r.family_slug) && typeof r.family_name === "string" && r.family_name.length > 0;
}

/** Lignes recevables : forme exacte du panier, identités toutes distinctes. Sinon `null` (rien n'est écrit). */
function exactLines(lines: readonly unknown[]): DraftLine[] | null {
  if (lines.length === 0 || !lines.every(isDraftLine)) return null;
  const ids = new Set(lines.map((l) => lineIdentity(l as DraftLine)));
  if (ids.size !== lines.length) return null;
  return (lines as DraftLine[]).map((l) => ({ ...l, variant_axes: { ...l.variant_axes }, axes: [...l.axes] }));
}

/** Lecture tolérante d'un brouillon stocké : toute ligne ou référence illisible est écartée, un doublon d'identité aussi. */
export function parseQuoteDraft(raw: string | null): QuoteDraft {
  try {
    const p = JSON.parse(raw ?? "null") as { ack_sequence?: unknown; lines?: unknown; refs?: unknown } | null;
    if (!p || typeof p !== "object") return EMPTY_QUOTE_DRAFT;
    const seen = new Set<string>();
    const lines = (Array.isArray(p.lines) ? p.lines : []).filter(isDraftLine).filter((l) => !seen.has(lineIdentity(l)) && !!seen.add(lineIdentity(l)));
    const slugs = new Set<string>();
    const refs = (Array.isArray(p.refs) ? p.refs : []).filter(isRef).filter((r) => !slugs.has(r.family_slug) && !!slugs.add(r.family_slug));
    return { ack_sequence: Number.isSafeInteger(p.ack_sequence) ? (p.ack_sequence as number) : null, lines, refs };
  } catch {
    return EMPTY_QUOTE_DRAFT;
  }
}

// ---- Transformations pures (testées sans navigateur) ----

/** Fiche ou panier → brouillon : REMPLACE les lignes et vide les références (V5 `ajouter(true)`, `/devis?origine=panier`). `null` si les lignes ne sont pas exactes. */
export function replacedWith(lines: readonly unknown[], catalogueSequence: number): QuoteDraft | null {
  const exact = exactLines(lines);
  if (!exact || !Number.isSafeInteger(catalogueSequence)) return null;
  return { ack_sequence: catalogueSequence, lines: exact, refs: [] };
}

/**
 * « Reprendre mon panier » : brouillon vide → copie du panier ; sinon ajoute seulement les lignes dont l'identité exacte (article + axes) est absente.
 * Une ligne déjà présente n'est NI additionnée NI écrasée (`skipped`) : l'utilisateur ajuste lui-même. Les références et la génération déjà vue restent.
 */
export function withCartCopied(draft: QuoteDraft, cart: readonly DraftLine[], cartAck: number | null): { draft: QuoteDraft; added: number; skipped: number } {
  const present = new Set(draft.lines.map(lineIdentity));
  const fresh = cart.filter(isDraftLine).filter((l) => !present.has(lineIdentity(l)));
  const copied = exactLines(fresh) ?? [];
  return {
    draft: { ...draft, ack_sequence: draft.lines.length === 0 ? cartAck : draft.ack_sequence ?? cartAck, lines: [...draft.lines, ...copied] },
    added: copied.length,
    skipped: cart.length - copied.length,
  };
}

// ---- Stockage de l'onglet ----

let memory: string | null = null;
let cache: { raw: string | null; value: QuoteDraft } = { raw: null, value: EMPTY_QUOTE_DRAFT };

function readRaw(): string | null {
  try {
    return window.sessionStorage.getItem(QUOTE_DRAFT_KEY);
  } catch {
    return memory;
  }
}

function snapshot(): QuoteDraft {
  const raw = readRaw();
  if (raw !== cache.raw) cache = { raw, value: parseQuoteDraft(raw) };
  return cache.value;
}

function write(next: QuoteDraft): void {
  const raw = next.lines.length === 0 && next.refs.length === 0 ? null : JSON.stringify(next);
  memory = raw;
  try {
    if (raw === null) window.sessionStorage.removeItem(QUOTE_DRAFT_KEY);
    else window.sessionStorage.setItem(QUOTE_DRAFT_KEY, raw);
  } catch {
    /* mémoire de la page seulement */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

/**
 * Point d'entrée de la FICHE (Commerce-PRODUIT) et du panier : remplace le brouillon par ces lignes exactes, puis l'appelant navigue vers `/devis`.
 * Appeler seulement quand l'aperçu serveur de CES lignes autorise un devis (`quoteAllowed`), avec sa `catalogue_sequence`.
 * Renvoie `false` sans rien écrire si une ligne n'a pas la forme exacte du panier, si deux lignes ont la même identité, ou si la liste est vide.
 */
export function startQuote(lines: readonly DraftLine[], catalogueSequence: number): boolean {
  const next = replacedWith(lines, catalogueSequence);
  if (!next) return false;
  write(next);
  return true;
}

export type QuoteDraftApi = {
  draft: QuoteDraft;
  copyCart: (cart: readonly DraftLine[], cartAck: number | null) => { added: number; skipped: number };
  setQuantity: (index: number, quantity: number) => void;
  removeLine: (index: number) => void;
  addRef: (ref: QuoteRef) => "added" | "present" | "invalid";
  removeRef: (slug: string) => void;
  acknowledge: (sequence: number) => void;
  clear: () => void;
};

/** Brouillon courant (vide au rendu serveur) et ses gestes ; aucun ne touche au panier. */
export function useQuoteDraft(): QuoteDraftApi {
  const draft = useSyncExternalStore(subscribe, snapshot, () => EMPTY_QUOTE_DRAFT);
  return {
    draft,
    copyCart: (cart, cartAck) => {
      const r = withCartCopied(snapshot(), cart, cartAck);
      if (r.added > 0) write(r.draft);
      return { added: r.added, skipped: r.skipped };
    },
    setQuantity: (index, quantity) => {
      const d = snapshot();
      if (!Number.isSafeInteger(quantity) || quantity < 1 || !d.lines[index]) return;
      write({ ...d, lines: d.lines.map((l, i) => (i === index ? { ...l, quantity } : l)) });
    },
    removeLine: (index) => {
      const d = snapshot();
      write({ ...d, lines: d.lines.filter((_, i) => i !== index) });
    },
    addRef: (ref) => {
      if (!isRef(ref)) return "invalid";
      const d = snapshot();
      if (d.refs.some((r) => r.family_slug === ref.family_slug)) return "present";
      write({ ...d, refs: [...d.refs, { family_slug: ref.family_slug, family_name: ref.family_name }] });
      return "added";
    },
    removeRef: (slug) => {
      const d = snapshot();
      write({ ...d, refs: d.refs.filter((r) => r.family_slug !== slug) });
    },
    acknowledge: (sequence) => {
      if (Number.isSafeInteger(sequence)) write({ ...snapshot(), ack_sequence: sequence });
    },
    clear: () => write(EMPTY_QUOTE_DRAFT),
  };
}
