/**
 * Cercle C, PR 5 : règles du panier du compte, sans réseau ni navigateur (testées telles quelles). Le brouillon ne porte aucun prix : les prix viennent toujours
 * de l'aperçu du serveur, et la génération vue (`ack_sequence`) fait annoncer « prix mis à jour » ; un article retiré est annoncé par les codes de l'aperçu.
 */
export type CartLine = {
  public_item_key: string;
  variant_axes: Record<string, string>;
  quantity: number;
  family_name: string;
  family_slug: string;
  axes: { label: string; value: string }[];
};
export const CART_KEY = "prodes_site_cart_draft_v3";
export const MARKER_KEY = "prodes_site_cart_account_v1";
export const HINT_KEY = "prodes_site_account_hint_v1";
export const MAX_QUANTITY = 1_000_000;
export const MAX_LINES = 100;

/** Identité de ligne C0 : clé + axes (ordre des axes indifférent, valeurs NFC). */
export function lineIdentity(l: { public_item_key: string; variant_axes: Record<string, string> }): string {
  const axes = Object.entries(l.variant_axes)
    .map(([k, v]) => [k, v.normalize("NFC")] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `${l.public_item_key}\u0000${JSON.stringify(axes)}`;
}
/** Empreinte stable (insensible à l'ordre des clés d'un jsonb) : identités et quantités seulement. */
export function fingerprint(lines: readonly CartLine[]): string {
  return JSON.stringify(lines.map((l) => `${lineIdentity(l)}\u0000${l.quantity}`).sort());
}
/** Réunion : chaque ligne une fois, la plus grande quantité ; jamais de somme (la même ligne ne double pas). */
export function mergeLines(first: readonly CartLine[], second: readonly CartLine[]): CartLine[] {
  const out = new Map<string, CartLine>();
  for (const l of [...first, ...second]) {
    const id = lineIdentity(l);
    const seen = out.get(id);
    out.set(id, seen === undefined ? l : { ...seen, quantity: Math.min(MAX_QUANTITY, Math.max(seen.quantity, l.quantity)) });
  }
  return [...out.values()].slice(0, MAX_LINES);
}
export const olderAck = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.min(a, b));

export type Marker = { owner: string; revision: number; fingerprint: string; ack: number | null };
export type Snapshot = { lines: readonly CartLine[]; ack: number | null };
export type ServerCart = Snapshot & { owner: string; revision: number };
export type Decision = "in_sync" | "adopt_server" | "push" | "conflict";

/**
 * Que faire à la connexion d'un appareil. Le panier d'un autre compte (marque d'un autre propriétaire) n'est JAMAIS envoyé : il est écarté.
 * Un conflit n'est jamais tranché sans le client : « account » (celui du compte), « device » (celui de cet appareil), « merge » (réunion).
 */
export function decide(local: Snapshot, server: ServerCart, marker: Marker | null): Decision {
  const lf = fingerprint(local.lines);
  const sf = fingerprint(server.lines);
  const same = lf === sf && local.ack === server.ack;
  if (marker !== null && marker.owner === server.owner) {
    const localChanged = lf !== marker.fingerprint || local.ack !== marker.ack;
    const serverChanged = server.revision !== marker.revision;
    if (!localChanged && !serverChanged) return "in_sync";
    if (!localChanged) return "adopt_server";
    if (!serverChanged) return "push";
    return same ? "in_sync" : "conflict";
  }
  if (marker !== null) return server.lines.length === 0 ? "in_sync" : "adopt_server";
  if (same) return "in_sync";
  if (local.lines.length === 0) return "adopt_server";
  if (server.lines.length === 0) return "push";
  return "conflict";
}
export function resolve(choice: "account" | "device" | "merge", local: Snapshot, server: Snapshot): { lines: CartLine[]; ack: number | null } {
  if (choice === "account") return { lines: [...server.lines], ack: server.ack };
  if (choice === "device") return { lines: [...local.lines], ack: local.ack };
  return { lines: mergeLines(server.lines, local.lines), ack: olderAck(server.ack, local.ack) };
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function readMarker(store: Store): Marker | null {
  try {
    const p = JSON.parse(store.getItem(MARKER_KEY) ?? "null") as Partial<Marker> | null;
    if (p && typeof p.owner === "string" && Number.isSafeInteger(p.revision) && typeof p.fingerprint === "string" && (p.ack === null || Number.isSafeInteger(p.ack))) return p as Marker;
  } catch { /* illisible : pas de marque */ }
  return null;
}
export function writeMarker(store: Store, marker: Marker): void { try { store.setItem(MARKER_KEY, JSON.stringify(marker)); } catch { /* brouillon seulement */ } }
/** Connexion réussie : l'appareil peut interroger le panier du compte (aucune requête tant que personne ne s'est connecté ici). */
export function noteLogin(store: Store): void { try { store.setItem(HINT_KEY, "1"); } catch { /* sans effet */ } }
/**
 * Déconnexion ou session finie : si le panier de cet appareil est celui d'un compte, il est effacé ici (jamais laissé au prochain utilisateur) ; le panier
 * d'un visiteur sans compte, lui, reste. Le panier du compte, lui, reste sur le serveur.
 */
export function forgetAccountCart(store: Store): boolean {
  const owned = readMarker(store) !== null;
  try {
    if (owned) { store.removeItem(CART_KEY); store.removeItem(MARKER_KEY); }
    store.removeItem(HINT_KEY);
  } catch { /* sans effet */ }
  return owned;
}
