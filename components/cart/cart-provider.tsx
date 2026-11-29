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
  CART_KEY, HINT_KEY, MARKER_KEY, decide, fingerprint, forgetAccountCart, lineIdentity, readMarker, resolve, writeMarker,
  type CartLine, type ServerCart,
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

type CartApi = {
  lines: DraftLine[];
  ackSequence: number | null;
  ready: boolean;
  add: (line: DraftLine, catalogueSequence: number, opts?: { announce?: boolean; opener?: HTMLElement | null }) => void;
  setQuantity: (index: number, quantity: number) => void;
  acknowledge: (sequence: number) => void;
  remove: (index: number) => void;
  clear: () => void;
  /** Cercle C, PR 5 : état de la sauvegarde du panier du compte (« off » = aucun compte connecté ici ou interrupteur éteint). */
  accountSync: AccountSync;
  resolveConflict: (choice: "account" | "device" | "merge") => void;
  dismissAccountNotice: () => void;
};

export type AccountSync =
  | { status: "off" | "checking" | "synced" | "saving" | "error"; notice: string | null }
  | { status: "conflict"; notice: string | null; account: { lines: number; ack: number | null }; device: { lines: number } };

export const CART_ADDED_EVENT = "prodes:cart-added";
const KEY = CART_KEY;
export const MAX_QUANTITY = 1_000_000; // C0 §6
const Ctx = createContext<CartApi | null>(null);

function isDraftLine(x: unknown): x is DraftLine {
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

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [ackSequence, setAck] = useState<number | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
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
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ ack_sequence: ackSequence, lines }));
    } catch {
      /* brouillon seulement */
    }
  }, [lines, ackSequence, ready]);

  // Synchronisation entre onglets : un autre onglet a modifié le brouillon.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      try {
        const p = e.newValue ? (JSON.parse(e.newValue) as { lines?: unknown; ack_sequence?: unknown }) : { lines: [] };
        setLines(Array.isArray(p.lines) ? p.lines.filter(isDraftLine) : []);
        setAck(Number.isSafeInteger(p.ack_sequence) ? (p.ack_sequence as number) : null);
      } catch {
        /* ignoré */
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const add = useCallback((line: DraftLine, sequence: number, opts?: { announce?: boolean; opener?: HTMLElement | null }) => {
    emitMetric(line.public_item_key, "add_to_cart");
    setLines((prev) => {
      const id = lineIdentity(line);
      const i = prev.findIndex((l) => lineIdentity(l) === id);
      if (i === -1) return [...prev, line];
      return prev.map((l, j) => (j === i ? { ...l, quantity: Math.min(MAX_QUANTITY, l.quantity + line.quantity) } : l));
    });
    // Le premier ajout fixe la génération vue ; un ajout sur une autre génération ne l'écrase pas silencieusement :
    // la page panier signalera l'écart et demandera une vérification explicite.
    setAck((prev) => (prev === null ? sequence : prev));
    // Le tiroir du panier s'ouvre à chaque ajout (V-E21-02), sauf quand l'appelant enchaîne sur une autre page (`announce: false`).
    if (opts?.announce !== false && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(CART_ADDED_EVENT, { detail: { opener: opts?.opener ?? null } }));
  }, []);
  const setQuantity = useCallback((index: number, quantity: number) => {
    const q = Math.max(1, Math.min(MAX_QUANTITY, Math.floor(quantity)));
    setLines((prev) => prev.map((l, j) => (j === index ? { ...l, quantity: q } : l)));
  }, []);
  const acknowledge = useCallback((sequence: number) => setAck(sequence), []);
  const remove = useCallback((index: number) => {
    setLines((prev) => {
      const next = prev.filter((_, j) => j !== index);
      if (next.length === 0) setAck(null);
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    setLines([]);
    setAck(null);
  }, []);

  // ---- Cercle C, PR 5 : sauvegarde du panier du compte (aucune requête tant qu'aucun compte ne s'est connecté sur cet appareil) ----
  const linesRef = useRef(lines);
  const ackRef = useRef(ackSequence);
  linesRef.current = lines;
  ackRef.current = ackSequence;
  const [accountSync, setAccountSync] = useState<AccountSync>({ status: "off", notice: null });
  const pending = useRef<ServerCart | null>(null);
  const checked = useRef(false);
  const tried = useRef("");
  const store = (): Storage | null => {
    try { return window.localStorage; } catch { return null; }
  };
  const toServer = (data: unknown): ServerCart | null => {
    const d = data as { owner?: unknown; revision?: unknown; ack_sequence?: unknown; lines?: unknown } | null;
    if (!d || typeof d.owner !== "string" || !Number.isSafeInteger(d.revision) || !Array.isArray(d.lines)) return null;
    return { owner: d.owner, revision: d.revision as number, ack: Number.isSafeInteger(d.ack_sequence) ? (d.ack_sequence as number) : null, lines: d.lines.filter(isDraftLine) as CartLine[] };
  };
  const ERROR_NOTICE = "La sauvegarde de votre panier n'a pas abouti ; il reste sur cet appareil.";
  const finish = useCallback((wipe: boolean) => {
    const st = store();
    if (st && wipe && forgetAccountCart(st)) { setLines([]); setAck(null); }
    else if (st) { try { st.removeItem(HINT_KEY); st.removeItem(MARKER_KEY); } catch { /* sans effet */ } }
    setAccountSync({ status: "off", notice: null });
  }, []);
  const remember = (server: ServerCart) => {
    const st = store();
    if (st) writeMarker(st, { owner: server.owner, revision: server.revision, fingerprint: fingerprint(server.lines), ack: server.ack });
  };
  const conflictOf = (server: ServerCart): AccountSync => ({
    status: "conflict", notice: null, account: { lines: server.lines.length, ack: server.ack }, device: { lines: linesRef.current.length },
  });
  const push = useCallback(async (toSend: DraftLine[], ack: number | null, base: number) => {
    setAccountSync((prev) => ({ status: "saving", notice: prev.notice }));
    try {
      const r = await fetch("/api/compte/panier", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ base_revision: base, ack_sequence: ack, lines: toSend }) });
      if (r.status === 401) return finish(true);
      if (r.status === 404) return finish(false);
      const server = toServer(await r.json().catch(() => null));
      if (r.status === 200 && server) {
        const st = store();
        if (st) writeMarker(st, { owner: server.owner, revision: server.revision, fingerprint: fingerprint(toSend as CartLine[]), ack });
        setAccountSync({ status: "synced", notice: null });
        return;
      }
      if (r.status === 409 && server) {
        if (fingerprint(server.lines) === fingerprint(toSend as CartLine[]) && server.ack === ack) { remember(server); setAccountSync({ status: "synced", notice: null }); return; }
        pending.current = server;
        setAccountSync(conflictOf(server));
        return;
      }
      setAccountSync({ status: "error", notice: ERROR_NOTICE });
    } catch {
      setAccountSync({ status: "error", notice: ERROR_NOTICE });
    }
  }, [finish]);

  useEffect(() => {
    if (!ready || checked.current) return;
    const st = store();
    if (!st || (st.getItem(HINT_KEY) !== "1" && readMarker(st) === null)) return;
    checked.current = true;
    setAccountSync({ status: "checking", notice: null });
    void (async () => {
      try {
        const r = await fetch("/api/compte/panier", { credentials: "same-origin", cache: "no-store" });
        if (r.status === 401) return finish(true);
        if (r.status === 404) return finish(false);
        const server = r.ok ? toServer(await r.json()) : null;
        if (!server) throw new Error("PANIER_ILLISIBLE");
        let local = { lines: linesRef.current as CartLine[], ack: ackRef.current };
        let marker = readMarker(st);
        if (marker !== null && marker.owner !== server.owner) {
          // Le panier de cet appareil est celui d'un autre compte : il n'est jamais envoyé ni montré à celui-ci.
          setLines([]); setAck(null); local = { lines: [], ack: null }; marker = null;
        }
        const todo = decide(local, server, marker);
        if (todo === "in_sync") { remember(server); setAccountSync({ status: "synced", notice: null }); }
        else if (todo === "adopt_server") {
          setLines(server.lines as DraftLine[]); setAck(server.ack); remember(server);
          setAccountSync({ status: "synced", notice: server.lines.length > 0 ? "Votre panier du compte a été retrouvé sur cet appareil." : null });
        } else if (todo === "push") void push(local.lines as DraftLine[], local.ack, server.revision);
        else { pending.current = server; setAccountSync(conflictOf(server)); }
      } catch {
        setAccountSync({ status: "error", notice: ERROR_NOTICE });
      }
    })();
  }, [ready, finish, push]);

  // Chaque changement du panier d'un appareil relié à un compte est sauvegardé (une seconde et demie après le dernier geste) ; un échec n'est pas rejoué en boucle.
  useEffect(() => {
    if (!ready || (accountSync.status !== "synced" && accountSync.status !== "error")) return;
    const st = store();
    const marker = st ? readMarker(st) : null;
    if (!st || marker === null) return;
    if (fingerprint(lines as CartLine[]) === marker.fingerprint && ackSequence === marker.ack) return;
    const key = `${fingerprint(lines as CartLine[])}|${ackSequence}`;
    if (accountSync.status === "error" && tried.current === key) return;
    const timer = setTimeout(() => {
      const fresh = readMarker(st);
      if (fresh === null) return;
      tried.current = key;
      void push(linesRef.current, ackRef.current, fresh.revision);
    }, 1500);
    return () => clearTimeout(timer);
  }, [lines, ackSequence, ready, accountSync.status, push]);

  const resolveConflict = useCallback((choice: "account" | "device" | "merge") => {
    const server = pending.current;
    if (!server) return;
    pending.current = null;
    const next = resolve(choice, { lines: linesRef.current as CartLine[], ack: ackRef.current }, server);
    setLines(next.lines as DraftLine[]);
    setAck(next.ack);
    if (choice === "account") { remember(server); setAccountSync({ status: "synced", notice: "Le panier de votre compte est rétabli sur cet appareil." }); }
    else void push(next.lines as DraftLine[], next.ack, server.revision);
  }, [push]);
  const dismissAccountNotice = useCallback(() => setAccountSync((prev) => (prev.status === "conflict" ? prev : { ...prev, notice: null })), []);

  const api = useMemo(
    () => ({ lines, ackSequence, ready, add, setQuantity, acknowledge, remove, clear, accountSync, resolveConflict, dismissAccountNotice }),
    [lines, ackSequence, ready, add, setQuantity, acknowledge, remove, clear, accountSync, resolveConflict, dismissAccountNotice],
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
  const { lines, ready } = useCart();
  const n = lines.length;
  return (
    <span className="tabular ml-1.5 inline-flex min-w-6 justify-center rounded-full bg-brand px-1.5 text-xs font-semibold leading-5 text-white" aria-label={ready ? `${n} ligne${n > 1 ? "s" : ""}` : "chargement"}>
      {ready ? n : "…"}
    </span>
  );
}
