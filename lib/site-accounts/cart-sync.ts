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
export const SESSION_EVENT = "prodes:account-session-changing";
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
export function mergeLines(first: readonly CartLine[], second: readonly CartLine[]): CartLine[] | null {
  const out = new Map<string, CartLine>();
  for (const l of [...first, ...second]) {
    const id = lineIdentity(l);
    const seen = out.get(id);
    out.set(id, seen === undefined ? l : { ...seen, quantity: Math.min(MAX_QUANTITY, Math.max(seen.quantity, l.quantity)) });
  }
  return out.size > MAX_LINES ? null : [...out.values()];
}
export const olderAck = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.min(a, b));

export type Marker = { owner: string; revision: number; fingerprint: string; ack: number | null; hint?: string };
export type Snapshot = { lines: readonly CartLine[]; ack: number | null };
export type ServerCart = Snapshot & { owner: string; revision: number };
export type Decision = "in_sync" | "adopt_server" | "push" | "conflict";
export type VerifiedSession = { hint: string; owner: string };
export type PendingConflict = { hint: string; server: ServerCart };

/** Une réponse ne vaut que pour la connexion qui a lancé la requête (y compris après lecture du JSON). */
export const isCurrent = (startHint: string | null, nowHint: string | null): boolean => !!startHint && startHint === nowHint;
export const isCurrentRequest = (startHint: string | null, nowHint: string | null, startOwner: string | null, nowOwner: string | null): boolean => isCurrent(startHint, nowHint) && startOwner === nowOwner;
export const canPush = (verified: VerifiedSession | null, nowHint: string | null): verified is VerifiedSession => verified !== null && isCurrent(verified.hint, nowHint);
/** Un brouillon marqué reste masqué tant que son propriétaire n'est pas vérifié pour cette connexion. */
export const canShowOwnedCart = (marker: Marker | null, verified: VerifiedSession | null, nowHint: string | null): boolean => marker === null || isCurrent(marker.hint ?? null, nowHint) || (canPush(verified, nowHint) && marker.owner === verified.owner);
/** Un geste sur un panier masqué commence un brouillon visiteur ; jamais d'ajout dans les articles du compte précédent. */
export function cartForEdit(local: Snapshot, marker: Marker | null, verified: VerifiedSession | null, nowHint: string | null): Snapshot {
  return canShowOwnedCart(marker, verified, nowHint) ? local : { lines: [], ack: null };
}
export function canResolve(pending: PendingConflict, verified: VerifiedSession | null, nowHint: string | null, marker: Marker | null): boolean {
  return canPush(verified, nowHint) && isCurrent(pending.hint, nowHint) && pending.server.owner === verified.owner && marker?.owner === verified.owner;
}

export function reconcile(local: Snapshot, server: ServerCart, marker: Marker | null): { local: Snapshot; decision: Decision } {
  if (marker !== null && marker.owner !== server.owner) return reconcile({ lines: [], ack: null }, server, null);
  return { local, decision: decide(local, server, marker) };
}
export function conflictDetails(local: Snapshot, server: ServerCart) {
  return { account: { lines: server.lines.length, ack: server.ack }, device: { lines: local.lines.length }, canMerge: mergeLines(local.lines, server.lines) !== null };
}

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
export function resolve(choice: "account" | "device" | "merge", local: Snapshot, server: Snapshot): { lines: CartLine[]; ack: number | null } | null {
  if (choice === "account") return { lines: [...server.lines], ack: server.ack };
  if (choice === "device") return { lines: [...local.lines], ack: local.ack };
  const lines = mergeLines(server.lines, local.lines);
  return lines === null ? null : { lines, ack: olderAck(server.ack, local.ack) };
}
export function resolvePending(pending: PendingConflict, nowHint: string | null, choice: "account" | "device" | "merge", local: Snapshot) {
  return isCurrent(pending.hint, nowHint) ? resolve(choice, local, pending.server) : null;
}

/** Les révisions d'un même propriétaire ne changent pas de session ; une autre identité invalide tout travail en vol. */
export function shouldRecheck(key: string | null, oldValue: string | null, newValue: string | null): boolean {
  if (key === null) return true; // localStorage.clear()
  if (key === HINT_KEY) return oldValue !== newValue;
  if (key !== MARKER_KEY) return false;
  const owner = (value: string | null): unknown => { try { return JSON.parse(value ?? "null")?.owner ?? null; } catch { return null; } };
  return owner(oldValue) !== owner(newValue);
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
export function noteLogin(store: Store): void { try { store.removeItem(HINT_KEY); store.setItem(HINT_KEY, crypto.randomUUID()); } catch { /* ancien identifiant invalidé même si la nouvelle écriture échoue */ } }
/** Interrupteur fermé : on cesse les requêtes, sans perdre la provenance nécessaire à la déconnexion. */
export function disableAccountCart(store: Store): void { try { store.removeItem(HINT_KEY); } catch { /* sans effet */ } }
/** Propriétaire refusé : garder la connexion pour refaire un GET, jamais les articles de l'ancien compte. */
export function discardOwnedCart(store: Store): void { try { store.removeItem(CART_KEY); store.removeItem(MARKER_KEY); } catch { /* sans effet */ } }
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

// ---- Chargement du panier du compte refusé (429, erreur serveur, réseau) : jamais un faux « panier vide » ----
export const MAX_LOAD_ATTEMPTS = 4;
export const LOAD_NOTICE = "Votre panier n'a pas pu être chargé.";
export type LoadRetry = { retry: true; delayMs: number } | { retry: false };
/**
 * Relecture automatique bornée. `attempt` = nombre d'échecs de chargement jusqu'ici (1 au premier). Retry-After (en secondes) est respecté, entre 1 s et
 * 2 min ; sans lui, 2 s, 5 s puis 15 s. Après MAX_LOAD_ATTEMPTS échecs, on s'arrête et le client relance lui-même (« Réessayer »). 401 et 404 ne passent pas ici.
 */
export function loadRetry(status: number, retryAfter: string | null, attempt: number): LoadRetry {
  if (!(status === 0 || status === 429 || status >= 500) || attempt >= MAX_LOAD_ATTEMPTS) return { retry: false };
  const seconds = retryAfter !== null && /^\d{1,6}$/.test(retryAfter.trim()) ? Number(retryAfter.trim()) : null;
  const delayMs = seconds !== null ? Math.min(120_000, Math.max(1_000, seconds * 1000)) : [2_000, 5_000, 15_000][attempt - 1] ?? 15_000;
  return { retry: true, delayMs };
}
export type CartScreen = "lines" | "empty" | "loading" | "unavailable";
/** Ce que la page panier montre : « vide » seulement quand le panier est réellement vide, jamais pendant ou après un chargement refusé. */
export function cartScreen(syncStatus: string, visibleLines: number): CartScreen {
  if (visibleLines > 0) return "lines";
  if (syncStatus === "unavailable") return "unavailable";
  if (syncStatus === "checking") return "loading";
  return "empty";
}

/** Pastille « Panier » : « non chargé » (tiret) pendant un refus ou un contrôle en cours, jamais 0 à la place d'un panier qu'on n'a pas pu lire. */
export function cartBadge(ready: boolean, syncStatus: string, visibleLines: number): { text: string; label: string } {
  if (!ready) return { text: "…", label: "chargement" };
  if (visibleLines === 0 && syncStatus === "unavailable") return { text: "–", label: "panier non chargé" };
  if (visibleLines === 0 && syncStatus === "checking") return { text: "…", label: "chargement" };
  return { text: String(visibleLines), label: `${visibleLines} ligne${visibleLines > 1 ? "s" : ""}` };
}
/** La phrase « conservé » n'est vraie, et dite, que si l'appareil a réellement des lignes. */
export const deviceKeptSentence = (deviceLines: number): string => (deviceLines > 0 ? "Le panier de cet appareil est conservé." : "");
