"use client";

/**
 * Panier UNIQUE côté client = brouillon (localStorage, une seule clé, aucune donnée personnelle, aucun prix).
 * - Une ligne par `(public_item_key, variant_axes)` (C0 §10, R-01) : ajouter la même variante INCRÉMENTE la ligne.
 * - `ackSequence` = génération (`catalogue_sequence`) dont le client a VU les prix en dernier (ajout ou
 *   « J'ai vérifié les nouveaux prix »). C'est elle qui est envoyée au serveur : si le catalogue a changé
 *   entre-temps, le serveur répond `CART_STALE` / `CATALOG_CHANGED` (revue A2 F-10), jamais un prix reconduit.
 * - Les prix affichés viennent TOUJOURS de `/api/site/cart/preview` ; devis et commande revalident tout.
 * Pas de cookie, pas de second panier, pas d'action serveur.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { AxisDisplay } from "@/components/site/format";
import { emitMetric } from "@/lib/site-metrics/browser";
import {
  CART_KEY, HINT_KEY, LOAD_NOTICE, cartBadge, SESSION_EVENT, canPush, canResolve, canShowOwnedCart, cartForEdit, conflictDetails, disableAccountCart, discardOwnedCart, fingerprint, forgetAccountCart, isCurrent, isCurrentRequest, lineIdentity, loadRetry, readMarker, reconcile, resolvePending, shouldRecheck, writeMarker,
  type CartLine, type Marker, type PendingConflict, type ServerCart, type VerifiedSession,
} from "@/lib/site-accounts/cart-sync";

export { lineIdentity };

export type DraftLine = {
  public_item_key: string;
  variant_axes: Record<string, string>;
  quantity: number;
  family_name: string;
  family_slug: string;
  axes: AxisDisplay[];
};

/**
 * DA6 (décision de l'Owner, 03/12) : le produit vient d'être ajouté seul alors que sa famille a des accessoires ; le panier qui s'ouvre montre la ligne ajoutée et
 * rappelle les accessoires (« Souvent pris avec ce produit »), chacun avec son « Ajouter aussi ». Montants : ceux de l'aperçu serveur, déjà mis en texte.
 */
export type CartRecall = {
  added: { text: string; amount: string | null; image_sha256: string | null };
  /** `price` : montant déjà mis en texte, ou `null` sans prix ; `quoteOnly` : l'accessoire est « sur devis » (QUOTE_ONLY). Sans prix et sans `quoteOnly` : « Prix non disponible » (02 §9.2). */
  suggestions: { name: string; image_sha256: string | null; price: string | null; quoteOnly?: boolean; draft: DraftLine }[];
};

type CartApi = {
  lines: DraftLine[];
  ackSequence: number | null;
  ready: boolean;
  add: (line: DraftLine, catalogueSequence: number, opts?: { announce?: boolean; opener?: HTMLElement | null; recall?: CartRecall }) => void;
  setQuantity: (index: number, quantity: number) => void;
  acknowledge: (sequence: number) => void;
  remove: (index: number) => void;
  clear: () => void;
  /** Cercle C, PR 5 : état de la sauvegarde du panier du compte (« off » = aucun compte connecté ici ou interrupteur éteint). */
  accountSync: AccountSync;
  resolveConflict: (choice: "account" | "device" | "merge") => void;
  dismissAccountNotice: () => void;
  /** Relit le panier du compte après un refus (bouton « Réessayer »). */
  retryAccountCart: () => void;
};

export type AccountSync =
  | { status: "off" | "checking" | "synced" | "saving" | "error"; notice: string | null }
  | { status: "unavailable"; notice: string; retrying: boolean; deviceLines: number }
  | { status: "conflict"; notice: string | null; account: { lines: number; ack: number | null }; device: { lines: number }; canMerge: boolean };

export const CART_ADDED_EVENT = "prodes:cart-added";
const KEY = CART_KEY;
export const MAX_QUANTITY = 1_000_000; // C0 §6
const Ctx = createContext<CartApi | null>(null);

export function isDraftLine(x: unknown): x is DraftLine {
  if (!x || typeof x !== "object") return false;
  const l = x as Record<string, unknown>;
  return (
    typeof l.public_item_key === "string" &&
    /^PI-[0-9A-Z]{9}$/.test(l.public_item_key) &&
    !!l.variant_axes &&
    typeof l.variant_axes === "object" &&
    Object.values(l.variant_axes as object).every((v) => typeof v === "string") &&
    Number.isSafeInteger(l.quantity) &&
    (l.quantity as number) >= 1 &&
    (l.quantity as number) <= MAX_QUANTITY &&
    typeof l.family_name === "string" &&
    typeof l.family_slug === "string" &&
    Array.isArray(l.axes)
  );
}

/** Corps d'une réponse laissée de côté (erreur, demande périmée) : lu jusqu'au bout sans attendre, sinon le navigateur garde la requête ouverte (escape.ui du 14/12). */
function drain(r: Response): void { void r.arrayBuffer().catch(() => undefined); }
function store(): Storage | null { try { return window.localStorage; } catch { return null; } }
function hint(st = store()): string | null { try { return st?.getItem(HINT_KEY) ?? null; } catch { return null; } }
function draft(st: Storage): { lines: DraftLine[]; ack: number | null } {
  try {
    const p = JSON.parse(st.getItem(KEY) ?? "null");
    return { lines: Array.isArray(p?.lines) ? p.lines.filter(isDraftLine) : [], ack: Number.isSafeInteger(p?.ack_sequence) ? p.ack_sequence : null };
  } catch { return { lines: [], ack: null }; }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [ackSequence, setAck] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const verified = useRef<VerifiedSession | null>(null);
  const localMarker = useRef<Marker | null>(null);

  const linesRef = useRef(lines);
  const ackRef = useRef(ackSequence);
  linesRef.current = lines;
  ackRef.current = ackSequence;
  const apply = (next: { lines: readonly CartLine[]; ack: number | null }) => {
    linesRef.current = next.lines as DraftLine[]; ackRef.current = next.ack;
    setLines(next.lines as DraftLine[]); setAck(next.ack);
  };

  const [accountSync, setAccountSync] = useState<AccountSync>({ status: "off", notice: null });
  const pending = useRef<PendingConflict | null>(null);
  const checked = useRef(false);
  const epoch = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const tried = useRef("");
  const loadAttempts = useRef(0);
  const loadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restart = useCallback(() => {
    if (loadTimer.current) clearTimeout(loadTimer.current);
    loadAttempts.current = 0;
    epoch.current++; checked.current = false; verified.current = null; pending.current = null; tried.current = "";
    setAccountSync({ status: "off", notice: null });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    try {
      localMarker.current = readMarker(window.localStorage);
      const raw = window.localStorage.getItem(KEY);
      if (raw) {
        const p = JSON.parse(raw) as { lines?: unknown; ack_sequence?: unknown };
        if (Array.isArray(p.lines)) {
          const seen = new Set<string>();
          const valid = p.lines.filter(isDraftLine).filter((l) => !seen.has(lineIdentity(l)) && seen.add(lineIdentity(l)));
          setLines(valid);
          setAck(Number.isSafeInteger(p.ack_sequence) ? (p.ack_sequence as number) : null);
        }
      }
    } catch {
      /* stockage indisponible ou illisible : panier vide */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const st = store();
    if (!st || !canShowOwnedCart(localMarker.current, verified.current, hint(st)) || !canShowOwnedCart(readMarker(st), verified.current, hint(st))) return;
    try {
      st.setItem(KEY, JSON.stringify({ ack_sequence: ackSequence, lines }));
    } catch {
      /* brouillon seulement */
    }
  }, [lines, ackSequence, ready]);

  // Synchronisation entre onglets : un autre onglet a modifié le brouillon.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      const st = store();
      if (!st) return;
      const latest = draft(st);
      localMarker.current = readMarker(st);
      setLines(latest.lines); setAck(latest.ack);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const edit = useCallback((change: (local: { lines: readonly CartLine[]; ack: number | null }) => { lines: readonly CartLine[]; ack: number | null }) => {
    const st = store();
    const storedMarker = st ? readMarker(st) : null;
    const changedOwner = st && localMarker.current?.owner !== storedMarker?.owner;
    const local = changedOwner ? draft(st) : { lines: linesRef.current, ack: ackRef.current };
    if (changedOwner) localMarker.current = storedMarker;
    const currentHint = hint(st);
    let editable = cartForEdit(local, localMarker.current, verified.current, currentHint);
    if (st) editable = cartForEdit(editable, readMarker(st), verified.current, currentHint);
    if (editable !== local) { if (st) discardOwnedCart(st); localMarker.current = null; restart(); }
    const next = change(editable);
    apply(next);
    // Le GET en vol peut terminer avant le prochain effet React : rendre le geste visible au contrôle immédiatement.
    try { st?.setItem(KEY, JSON.stringify({ lines: next.lines, ack_sequence: next.ack })); } catch { /* brouillon seulement */ }
  }, [restart]);
  const add = useCallback((line: DraftLine, sequence: number, opts?: { announce?: boolean; opener?: HTMLElement | null; recall?: CartRecall }) => {
    emitMetric(line.public_item_key, "add_to_cart");
    edit((local) => {
      const id = lineIdentity(line);
      const i = local.lines.findIndex((l) => lineIdentity(l) === id);
      const next = i === -1 ? [...local.lines, line] : local.lines.map((l, j) => j === i ? { ...l, quantity: Math.min(MAX_QUANTITY, l.quantity + line.quantity) } : l);
      return { lines: next, ack: local.ack === null ? sequence : local.ack };
    });
    if (opts?.announce !== false && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(CART_ADDED_EVENT, { detail: { opener: opts?.opener ?? null, recall: opts?.recall ?? null } }));
  }, [edit]);
  const setQuantity = useCallback((index: number, quantity: number) => {
    const q = Math.max(1, Math.min(MAX_QUANTITY, Math.floor(quantity)));
    edit((local) => ({ ...local, lines: local.lines.map((l, j) => j === index ? { ...l, quantity: q } : l) }));
  }, [edit]);
  const acknowledge = useCallback((sequence: number) => edit((local) => ({ ...local, ack: sequence })), [edit]);
  const remove = useCallback((index: number) => {
    edit((local) => {
      const next = local.lines.filter((_, j) => j !== index);
      return { lines: next, ack: next.length === 0 ? null : local.ack };
    });
  }, [edit]);
  const clear = useCallback(() => edit(() => ({ lines: [], ack: null })), [edit]);

  // ---- Cercle C, PR 5 : sauvegarde du panier du compte (aucune requête tant qu'aucun compte ne s'est connecté sur cet appareil) ----
  const toServer = (data: unknown): ServerCart | null => {
    const d = data as { owner?: unknown; revision?: unknown; ack_sequence?: unknown; lines?: unknown } | null;
    if (!d || typeof d.owner !== "string" || !Number.isSafeInteger(d.revision) || !Array.isArray(d.lines)) return null;
    return { owner: d.owner, revision: d.revision as number, ack: Number.isSafeInteger(d.ack_sequence) ? (d.ack_sequence as number) : null, lines: d.lines.filter(isDraftLine) as CartLine[] };
  };
  const ERROR_NOTICE = "La sauvegarde de votre panier n'a pas abouti ; il reste sur cet appareil.";
  const finish = useCallback((wipe: boolean) => {
    const st = store();
    if (st && wipe && forgetAccountCart(st)) { localMarker.current = null; apply({ lines: [], ack: null }); }
    else if (st) disableAccountCart(st);
    epoch.current++; verified.current = null; pending.current = null;
    setAccountSync({ status: "off", notice: null });
  }, []);
  const remember = (server: ServerCart, saved = { lines: server.lines, ack: server.ack }) => {
    const st = store();
    if (st) {
      // Publier le brouillon avant sa marque : aucun onglet ne doit lire les anciennes lignes sous le nouveau propriétaire.
      try { st.setItem(KEY, JSON.stringify({ lines: linesRef.current, ack_sequence: ackRef.current })); } catch { return; }
      localMarker.current = { owner: server.owner, revision: server.revision, fingerprint: fingerprint(saved.lines), ack: saved.ack, hint: verified.current?.hint };
      writeMarker(st, localMarker.current);
    }
  };
  /** Contrôle initial refusé : le panier de l'appareil n'est pas touché, un avis le dit (jamais « vide »), relecture bornée puis bouton « Réessayer ». */
  const loadFailed = (status: number, retryAfter: string | null, current: () => boolean) => {
    if (!current()) return;
    loadAttempts.current += 1;
    const plan = loadRetry(status, retryAfter, loadAttempts.current);
    const deviceLines = linesRef.current.length;
    if (!plan.retry) { setAccountSync({ status: "unavailable", notice: LOAD_NOTICE, retrying: false, deviceLines }); return; }
    setAccountSync({ status: "unavailable", notice: LOAD_NOTICE, retrying: true, deviceLines });
    loadTimer.current = setTimeout(() => {
      if (!current()) return;
      checked.current = false;
      setAttempt((n) => n + 1);
    }, plan.delayMs);
  };
  const retryAccountCart = useCallback(() => {
    if (loadTimer.current) clearTimeout(loadTimer.current);
    loadAttempts.current = 0;
    checked.current = false;
    setAttempt((n) => n + 1);
  }, []);
  const conflictOf = (server: ServerCart): AccountSync => ({ status: "conflict", notice: null, ...conflictDetails({ lines: linesRef.current, ack: ackRef.current }, server) });
  const push = useCallback(async (toSend: DraftLine[], ack: number | null, base: number, session: VerifiedSession) => {
    const startHint = hint();
    const startEpoch = epoch.current;
    if (!canPush(verified.current, startHint) || !isCurrent(session.hint, startHint) || session.owner !== verified.current.owner) return;
    const st = store();
    if (!st || readMarker(st)?.owner !== session.owner) return;
    const current = () => startEpoch === epoch.current && isCurrentRequest(startHint, hint(st), session.owner, readMarker(st)?.owner ?? null);
    setAccountSync((prev) => ({ status: "saving", notice: prev.notice }));
    try {
      const r = await fetch("/api/compte/panier", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ owner: session.owner, base_revision: base, ack_sequence: ack, lines: toSend }) });
      if (!current()) return drain(r);
      if (r.status === 401) { drain(r); return finish(true); }
      if (r.status === 404) { drain(r); return finish(false); }
      const data = await r.json().catch(() => null);
      if (!current()) return;
      if (r.status === 409 && data?.owner_changed === true) {
        const st = store(); if (st) discardOwnedCart(st);
        localMarker.current = null; apply({ lines: [], ack: null }); restart(); return;
      }
      const server = toServer(data);
      if (r.status === 200 && server && server.owner === session.owner) {
        remember(server, { lines: toSend, ack });
        setAccountSync({ status: "synced", notice: null }); return;
      }
      if (r.status === 409 && server && server.owner === session.owner) {
        if (fingerprint(server.lines) === fingerprint(toSend) && server.ack === ack) { remember(server); setAccountSync({ status: "synced", notice: null }); return; }
        pending.current = { hint: session.hint, server };
        setAccountSync(conflictOf(server)); return;
      }
      setAccountSync({ status: "error", notice: ERROR_NOTICE });
    } catch {
      if (current()) setAccountSync({ status: "error", notice: ERROR_NOTICE });
    }
  }, [finish, restart]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (shouldRecheck(e.key, e.oldValue, e.newValue)) restart();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(SESSION_EVENT, restart);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(SESSION_EVENT, restart); };
  }, [restart]);

  useEffect(() => () => { if (loadTimer.current) clearTimeout(loadTimer.current); }, []);

  useEffect(() => {
    if (!ready || checked.current) return;
    const st = store();
    const startHint = hint(st);
    if (!st || !startHint) return; // Une marque seule ne relance jamais une requête après un 404.
    const startEpoch = epoch.current;
    const startOwner = readMarker(st)?.owner ?? null;
    const current = () => startEpoch === epoch.current && isCurrentRequest(startHint, hint(st), startOwner, readMarker(st)?.owner ?? null);
    checked.current = true;
    setAccountSync((prev) => (prev.status === "unavailable" ? { ...prev, retrying: true } : { status: "checking", notice: null }));
    void (async () => {
      try {
        const r = await fetch("/api/compte/panier", { credentials: "same-origin", cache: "no-store" });
        if (!current()) return drain(r);
        if (r.status === 401) { drain(r); return finish(true); }
        if (r.status === 404) { drain(r); return finish(false); }
        if (!r.ok) { drain(r); return loadFailed(r.status, r.headers.get("retry-after"), current); }
        const server = toServer(await r.json().catch(() => null));
        if (!current()) return;
        if (!server) return loadFailed(500, null, current);
        loadAttempts.current = 0;
        // Relire ensemble brouillon et marque : un autre onglet a pu les actualiser pendant le GET.
        const { local, decision } = reconcile(draft(st), server, readMarker(st));
        apply(local);
        const session = { hint: startHint, owner: server.owner };
        verified.current = session;
        if (decision === "adopt_server") apply(server);
        remember(server);
        if (decision === "in_sync") setAccountSync({ status: "synced", notice: null });
        else if (decision === "adopt_server") setAccountSync({ status: "synced", notice: server.lines.length > 0 ? "Votre panier du compte a été retrouvé sur cet appareil." : null });
        else if (decision === "push") void push(local.lines as DraftLine[], local.ack, server.revision, session);
        else { pending.current = { hint: startHint, server }; setAccountSync(conflictOf(server)); }
      } catch {
        loadFailed(0, null, current);
      }
    })();
  }, [ready, attempt, finish, push]);

  // Chaque changement est sauvegardé après 1,5 s ; une panne du contrôle initial n'autorise jamais un envoi.
  useEffect(() => {
    if (!ready || (accountSync.status !== "synced" && accountSync.status !== "error")) return;
    const st = store();
    const session = verified.current;
    const marker = st ? readMarker(st) : null;
    if (!st || !canPush(session, hint(st)) || marker === null || marker.owner !== session.owner) return;
    if (fingerprint(lines) === marker.fingerprint && ackSequence === marker.ack) return;
    const key = `${fingerprint(lines)}|${ackSequence}`;
    if (accountSync.status === "error" && tried.current === key) return;
    const startEpoch = epoch.current;
    const timer = setTimeout(() => {
      const fresh = readMarker(st);
      if (startEpoch !== epoch.current || !isCurrent(session.hint, hint(st)) || fresh === null || fresh.owner !== session.owner) return;
      tried.current = key;
      void push(linesRef.current, ackRef.current, fresh.revision, session);
    }, 1500);
    return () => clearTimeout(timer);
  }, [lines, ackSequence, ready, accountSync.status, push]);

  const resolveConflict = useCallback((choice: "account" | "device" | "merge") => {
    const conflict = pending.current;
    if (!conflict) return;
    const st = store();
    if (!canResolve(conflict, verified.current, hint(st), st ? readMarker(st) : null)) { restart(); return; }
    const next = resolvePending(conflict, hint(), choice, { lines: linesRef.current, ack: ackRef.current });
    if (!next) return;
    pending.current = null;
    apply(next);
    const { server } = conflict;
    if (choice === "account") { remember(server); setAccountSync({ status: "synced", notice: "Le panier de votre compte est rétabli sur cet appareil." }); }
    else void push(next.lines as DraftLine[], next.ack, server.revision, { hint: conflict.hint, owner: server.owner });
  }, [push, restart]);
  const dismissAccountNotice = useCallback(() => setAccountSync((prev) => (prev.status === "conflict" || prev.status === "unavailable" ? prev : { ...prev, notice: null })), []);

  const st = store();
  const nowHint = hint(st);
  const showOwned = canShowOwnedCart(localMarker.current, verified.current, nowHint) && canShowOwnedCart(st ? readMarker(st) : null, verified.current, nowHint);
  const shownSync: AccountSync = accountSync.status === "conflict" && pending.current
    ? canResolve(pending.current, verified.current, nowHint, st ? readMarker(st) : null) ? { ...accountSync, ...conflictDetails({ lines, ack: ackSequence }, pending.current.server) } : { status: "off", notice: null }
    : accountSync;
  const api = useMemo(
    () => ({ lines: showOwned ? lines : [], ackSequence: showOwned ? ackSequence : null, ready, add, setQuantity, acknowledge, remove, clear, accountSync: shownSync, resolveConflict, dismissAccountNotice, retryAccountCart }),
    [showOwned, lines, ackSequence, ready, add, setQuantity, acknowledge, remove, clear, shownSync, resolveConflict, dismissAccountNotice, retryAccountCart],
  );
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useCart(): CartApi {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart hors CartProvider");
  return c;
}

/** Nombre de lignes (variantes) du panier, annoncé poliment. */
export function CartCount() {
  const { lines, ready, accountSync } = useCart();
  const badge = cartBadge(ready, accountSync.status, lines.length);
  return (
    <span className="tabular ml-1.5 inline-flex min-w-6 justify-center rounded-full bg-brand px-1.5 text-xs font-semibold leading-5 text-white" aria-label={badge.label}>
      {badge.text}
    </span>
  );
}
