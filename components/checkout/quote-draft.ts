"use client";

/**
 * Brouillon de demande de devis (V5, 03 UX-C16), DISTINCT du panier : copie contrôlée de lignes exactes venues de la fiche ou du panier,
 * plus des références indicatives (familles, sans prix ni quantité). Le panier n'est jamais lu ni modifié ici.
 * Stockage : `sessionStorage` de l'onglet (survit au rechargement et à la navigation, pas aux autres onglets ouverts ensuite) ; écriture refusée → la mémoire
 * de la page fait foi et l'ancien brouillon stocké est retiré (jamais relu à sa place).
 * Rien d'autre que l'identité des lignes (recopiée champ par champ), leur quantité, leurs libellés d'affichage et la génération vue n'est gardé : aucun prix,
 * aucune coordonnée, aucun message. Les prix viennent toujours de l'aperçu serveur ; l'envoi revalide tout. 200 lignes au plus (C0 business.ts MAX_LINES).
 * Session (docs/SITE_ACCOUNTS.md, Déconnexion) : le brouillon porte l'indice de connexion de l'appareil au moment de son écriture ; connexion, déconnexion
 * ou session finie changent cet indice : le brouillon est alors effacé, dans chaque onglet.
 */
import { useSyncExternalStore } from "react";
import { isDraftLine, MAX_QUANTITY, type DraftLine } from "@/components/cart/cart-provider";
import { HINT_KEY, SESSION_EVENT, lineIdentity } from "@/lib/site-accounts/cart-sync";

export const QUOTE_DRAFT_KEY = "prodes:quote-draft:v1";
const EVENT = "prodes:quote-draft";
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
/** C0 `business.ts` : une demande porte 200 lignes au plus. */
export const MAX_QUOTE_LINES = 200;

/** Référence indicative : une famille citée en exemple, jamais transformée en article ni chiffrée. */
export type QuoteRef = { family_slug: string; family_name: string };
export type QuoteDraft = { ack_sequence: number | null; lines: DraftLine[]; refs: QuoteRef[] };

export const EMPTY_QUOTE_DRAFT: QuoteDraft = Object.freeze({ ack_sequence: null, lines: [], refs: [] }) as QuoteDraft;

function isRef(x: unknown): x is QuoteRef {
  const r = x as Record<string, unknown> | null;
  return !!r && typeof r.family_slug === "string" && SLUG.test(r.family_slug) && typeof r.family_name === "string" && r.family_name.length > 0;
}

/** Recopie champ par champ : seuls les champs du brouillon passent (un `unit_amount` ou tout autre champ apporté par l'appelant est écarté). */
function copyLine(l: DraftLine): DraftLine {
  const axes: Record<string, string> = {};
  for (const [k, v] of Object.entries(l.variant_axes)) axes[k] = v;
  return {
    public_item_key: l.public_item_key,
    variant_axes: axes,
    quantity: l.quantity,
    family_name: l.family_name,
    family_slug: l.family_slug,
    axes: l.axes.filter((a) => !!a && typeof a.label === "string" && typeof a.value === "string").map((a) => ({ label: a.label, value: a.value })),
  };
}

/** Lignes recevables : forme exacte du panier, identités toutes distinctes, 200 au plus. Sinon `null` (rien n'est écrit). */
function exactLines(lines: readonly unknown[]): DraftLine[] | null {
  if (lines.length === 0 || lines.length > MAX_QUOTE_LINES || !lines.every(isDraftLine)) return null;
  const ids = new Set(lines.map((l) => lineIdentity(l as DraftLine)));
  if (ids.size !== lines.length) return null;
  return (lines as DraftLine[]).map(copyLine);
}

/** Lecture tolérante d'un brouillon stocké : toute ligne ou référence illisible est écartée, un doublon d'identité aussi. */
export function parseQuoteDraft(raw: string | null): QuoteDraft {
  try {
    const p = JSON.parse(raw ?? "null") as { ack_sequence?: unknown; lines?: unknown; refs?: unknown } | null;
    if (!p || typeof p !== "object") return EMPTY_QUOTE_DRAFT;
    const seen = new Set<string>();
    const lines = (Array.isArray(p.lines) ? p.lines : []).filter(isDraftLine).filter((l) => !seen.has(lineIdentity(l)) && !!seen.add(lineIdentity(l))).slice(0, MAX_QUOTE_LINES).map(copyLine);
    const slugs = new Set<string>();
    const refs = (Array.isArray(p.refs) ? p.refs : []).filter(isRef).filter((r) => !slugs.has(r.family_slug) && !!slugs.add(r.family_slug)).map((r) => ({ family_slug: r.family_slug, family_name: r.family_name }));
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
 * Une ligne déjà présente n'est NI additionnée NI écrasée (`skipped`) : l'utilisateur ajuste lui-même. Les références restent.
 * Génération : la plus ancienne des deux est gardée, pour que toute différence de prix depuis demande une reconfirmation.
 * Au-delà de 200 lignes, rien n'est copié (`tooMany`) : jamais une copie partielle silencieuse.
 */
export function withCartCopied(draft: QuoteDraft, cart: readonly DraftLine[], cartAck: number | null): { draft: QuoteDraft; added: number; skipped: number; tooMany: boolean } {
  const present = new Set(draft.lines.map(lineIdentity));
  const fresh = cart.filter(isDraftLine).filter((l) => !present.has(lineIdentity(l)));
  if (draft.lines.length + fresh.length > MAX_QUOTE_LINES) return { draft, added: 0, skipped: cart.length, tooMany: true };
  const copied = fresh.length === 0 ? [] : exactLines(fresh) ?? [];
  const ack = draft.lines.length === 0 || draft.ack_sequence === null ? cartAck : cartAck === null ? draft.ack_sequence : Math.min(draft.ack_sequence, cartAck);
  return {
    draft: { ...draft, ack_sequence: copied.length > 0 ? ack : draft.ack_sequence, lines: [...draft.lines, ...copied] },
    added: copied.length,
    skipped: cart.length - copied.length,
    tooMany: false,
  };
}

/** Quantité d'une ligne du brouillon : entier de 1 à MAX_QUANTITY, sinon refus (aucun écrêtage). */
export function withQuantity(draft: QuoteDraft, index: number, quantity: number): QuoteDraft | null {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY || !draft.lines[index]) return null;
  return { ...draft, lines: draft.lines.map((l, i) => (i === index ? { ...l, quantity } : l)) };
}

// ---- Stockage de l'onglet ----

let memory: string | null = null;
let memoryOnly = false; // une écriture a été refusée : la mémoire de la page fait foi jusqu'au rechargement
let cache: { raw: string | null; hint: string | null; value: QuoteDraft } = { raw: null, hint: null, value: EMPTY_QUOTE_DRAFT };

function currentHint(): string | null {
  try {
    return window.localStorage.getItem(HINT_KEY);
  } catch {
    return null;
  }
}

function readRaw(): string | null {
  if (memoryOnly) return memory;
  try {
    return window.sessionStorage.getItem(QUOTE_DRAFT_KEY);
  } catch {
    return memory;
  }
}

/** Le brouillon courant ; celui d'une autre session (indice de connexion différent) est vide. */
export function readQuoteDraft(): QuoteDraft {
  const raw = readRaw();
  const hint = currentHint();
  if (raw !== cache.raw || hint !== cache.hint) {
    let owner: unknown = null;
    try { owner = (JSON.parse(raw ?? "null") as { hint?: unknown } | null)?.hint ?? null; } catch { owner = null; }
    cache = { raw, hint, value: raw !== null && owner === hint ? parseQuoteDraft(raw) : EMPTY_QUOTE_DRAFT };
  }
  return cache.value;
}

function write(next: QuoteDraft): void {
  const raw = next.lines.length === 0 && next.refs.length === 0 ? null : JSON.stringify({ hint: currentHint(), ack_sequence: next.ack_sequence, lines: next.lines, refs: next.refs });
  memory = raw;
  try {
    if (raw === null) window.sessionStorage.removeItem(QUOTE_DRAFT_KEY);
    else window.sessionStorage.setItem(QUOTE_DRAFT_KEY, raw);
  } catch {
    // Quota ou stockage refusé : l'ancien brouillon ne doit jamais revenir à la place du nouveau.
    memoryOnly = true;
    try { window.sessionStorage.removeItem(QUOTE_DRAFT_KEY); } catch { /* rien à retirer */ }
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Connexion, déconnexion, session finie (ici ou dans un autre onglet) : le brouillon est effacé. */
function onSession(e: Event): void {
  if (e.type === "storage" && (e as StorageEvent).key !== HINT_KEY && (e as StorageEvent).key !== null) return;
  if (readRaw() !== null) write(EMPTY_QUOTE_DRAFT);
}

export function subscribeQuoteDraft(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener(SESSION_EVENT, onSession);
  window.addEventListener("storage", onSession);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener(SESSION_EVENT, onSession);
    window.removeEventListener("storage", onSession);
  };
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

/** Ce que disent le panier et le tiroir quand `startQuote` refuse : aucune navigation vers /devis. */
export const QUOTE_REFUSED = "Rien n’a été envoyé au devis : une demande compte 200 lignes au plus. Votre panier n’a pas changé.";

export type QuoteDraftApi = {
  draft: QuoteDraft;
  copyCart: (cart: readonly DraftLine[], cartAck: number | null) => { added: number; skipped: number; tooMany: boolean };
  /** `false` : quantité refusée (non entière, < 1 ou > 1 000 000), rien n'a changé. */
  setQuantity: (index: number, quantity: number) => boolean;
  removeLine: (index: number) => void;
  addRef: (ref: QuoteRef) => "added" | "present" | "invalid";
  removeRef: (slug: string) => void;
  acknowledge: (sequence: number) => void;
  clear: () => void;
};

/** Brouillon courant (vide au rendu serveur) et ses gestes ; aucun ne touche au panier. */
export function useQuoteDraft(): QuoteDraftApi {
  const draft = useSyncExternalStore(subscribeQuoteDraft, readQuoteDraft, () => EMPTY_QUOTE_DRAFT);
  return {
    draft,
    copyCart: (cart, cartAck) => {
      const r = withCartCopied(readQuoteDraft(), cart, cartAck);
      if (r.added > 0) write(r.draft);
      return { added: r.added, skipped: r.skipped, tooMany: r.tooMany };
    },
    setQuantity: (index, quantity) => {
      const next = withQuantity(readQuoteDraft(), index, quantity);
      if (next) write(next);
      return next !== null;
    },
    removeLine: (index) => {
      const d = readQuoteDraft();
      write({ ...d, lines: d.lines.filter((_, i) => i !== index) });
    },
    addRef: (ref) => {
      if (!isRef(ref)) return "invalid";
      const d = readQuoteDraft();
      if (d.refs.some((r) => r.family_slug === ref.family_slug)) return "present";
      write({ ...d, refs: [...d.refs, { family_slug: ref.family_slug, family_name: ref.family_name }] });
      return "added";
    },
    removeRef: (slug) => {
      const d = readQuoteDraft();
      write({ ...d, refs: d.refs.filter((r) => r.family_slug !== slug) });
    },
    acknowledge: (sequence) => {
      if (Number.isSafeInteger(sequence)) write({ ...readQuoteDraft(), ack_sequence: sequence });
    },
    clear: () => write(EMPTY_QUOTE_DRAFT),
  };
}
