"use client";

/**
 * Aperçu serveur du panier courant (C0 `selectPrice` par ligne, instant serveur) — partagé par panier, devis et
 * commande. Différé de 300 ms après chaque changement, annulé si le panier change entre-temps. États : chargement,
 * prêt, refusé (4xx, codes C0), indisponible (503 : catalogue ou configuration, le panier est conservé), réseau.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCart, type DraftLine } from "@/components/cart/cart-provider";
import { previewCart } from "@/components/site/api";
import type { PreviewJson } from "@/lib/site-business/client-types";
import { isUnpricedOnly } from "@/lib/site-catalog/quote-only";
import { lineIdentity } from "@/lib/site-accounts/cart-sync";

export type PreviewState =
  | { kind: "empty" }
  | { kind: "loading" }
  | { kind: "ready"; preview: PreviewJson }
  | { kind: "refused"; status: number; codes: string[] }
  | { kind: "unavailable"; code: string }
  | { kind: "network" };

export function useCartPreview(): { state: PreviewState; lines: DraftLine[]; refresh: () => void; stale: boolean } {
  const { lines, ready, ackSequence } = useCart();
  return usePreview(lines, ready, ackSequence);
}

/** Même aperçu pour d'autres lignes que le panier (brouillon de devis) : `ackSequence` = génération dont l'utilisateur a vu les prix. */
export function usePreview<L extends DraftLine>(lines: L[], ready: boolean, ackSequence: number | null): { state: PreviewState; lines: L[]; refresh: () => void; stale: boolean } {
  const [state, setState] = useState<PreviewState>({ kind: "loading" });
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  // Les lignes comptent par leur contenu (article, axes, quantité), pas par l'identité du tableau : le brouillon de devis est relu en un nouveau tableau à chaque
  // écriture, y compris quand l'utilisateur confirme les nouveaux prix (ack_sequence) ; relancer l'aperçu à ce moment désactivait « Envoyer » 300 ms et plus pour
  // des lignes inchangées (gate PC sur 8c03e460, order-flow « catalogue changé avant l'envoi quote »). Un vrai changement relance toujours l'aperçu.
  const key = JSON.stringify(lines.map((l) => [lineIdentity(l), l.quantity]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const held = useMemo(() => lines, [key]);

  useEffect(() => {
    const lines = held;
    if (!ready) return;
    if (lines.length === 0) {
      setState({ kind: "empty" });
      return;
    }
    const ctrl = new AbortController();
    setState({ kind: "loading" });
    const timer = setTimeout(async () => {
      try {
        const r = await previewCart(lines.map(({ public_item_key, variant_axes, quantity }) => ({ public_item_key, variant_axes, quantity })), ctrl.signal);
        if (r.network) return setState({ kind: "network" });
        if (r.status === 200 && r.json && Array.isArray(r.json.lines) && r.json.lines.length === lines.length) return setState({ kind: "ready", preview: r.json });
        if (r.status === 503) return setState({ kind: "unavailable", code: r.json?.site_status ?? "CATALOG_UNAVAILABLE" });
        setState({ kind: "refused", status: r.status, codes: r.json?.error_codes?.length ? r.json.error_codes : [r.json?.site_status ?? "TRANSPORT_ERROR"] });
      } catch {
        /* annulé : un nouvel aperçu suit */
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [held, ready, tick]);

  // Entre une modification des lignes et l'effet qui relance l'aperçu, l'ancien aperçu ne les décrit plus : il n'est jamais montré comme confirmé.
  const shown: PreviewState = !ready || (state.kind === "ready" && !previewMatches(state.preview, lines)) ? { kind: "loading" } : state;
  const stale = shown.kind === "ready" && ackSequence !== null && shown.preview.catalogue_sequence !== ackSequence;
  return { state: shown, lines, refresh, stale };
}

/** L'aperçu décrit exactement ces lignes, dans cet ordre : même article, mêmes axes, même quantité (le serveur renvoie les lignes telles qu'envoyées). */
export function previewMatches(preview: PreviewJson, lines: readonly { public_item_key: string; variant_axes: Record<string, string>; quantity: number }[]): boolean {
  return preview.lines.length === lines.length && preview.lines.every((p, i) => p.quantity === lines[i]!.quantity && lineIdentity(p) === lineIdentity(lines[i]!));
}

/** Bases fiscales des lignes chiffrées de l'aperçu. */
export function bases(preview: PreviewJson): Set<string> {
  const out = new Set<string>();
  for (const l of preview.lines) if (l.accepted && l.selection) out.add(l.selection.tax_basis_or_status);
  return out;
}

/**
 * Devis possible : toute ligne est chiffrée ou seulement sans prix maintenant (devis non chiffré, C0 §10.2). Une ligne SOUS LE MINIMUM de commande bloque
 * (décision EC du 13/12, 02 §9.2 « pas de demande tant que non corrigé ») : le motif est dit sur la ligne. Une vraie absence de prix laisse le devis possible.
 */
export function quoteAllowed(preview: PreviewJson): boolean {
  return preview.lines.every((l) => l.accepted || (isUnpricedOnly(l.error_codes) && !belowMinimum(l)));
}

/** La quantité de la ligne est sous le minimum de commande publié. */
export function belowMinimum(l: { quantity: number; minimum_quantity?: number }): boolean {
  return l.minimum_quantity !== undefined && l.quantity < l.minimum_quantity;
}

