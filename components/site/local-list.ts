"use client";

/**
 * Mémoires du navigateur : favoris, comparateur, récemment consultés. Chaque liste est un tableau d'adresses de Familles (slugs) tenu dans `localStorage`,
 * relu à chaque changement (autre onglet compris). Stockage refusé (navigation privée, quota) : la liste vit alors en mémoire pour la page, sans erreur.
 * Rien d'autre qu'une adresse n'est stocké : prix, noms et images sont toujours relus au serveur (le navigateur ne garde ni ne calcule aucun prix).
 */
import { useSyncExternalStore } from "react";

export const KEYS = { wishlist: "prodes_wishlist", compare: "prodes_compare", recent: "prodes_recent" } as const;
export type ListKey = (typeof KEYS)[keyof typeof KEYS];
export const LIMITS = { [KEYS.wishlist]: 50, [KEYS.compare]: 4, [KEYS.recent]: 12 } as const;
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
const EVENT = "prodes:lists";
const memory = new Map<string, string[]>();
const cache = new Map<string, { raw: string; value: string[] }>();
const EMPTY: string[] = [];

function readRaw(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "[]";
  } catch {
    return JSON.stringify(memory.get(key) ?? []);
  }
}

function snapshot(key: string): string[] {
  const raw = readRaw(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value;
  let value: string[] = EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) value = parsed.filter((s): s is string => typeof s === "string" && SLUG.test(s));
  } catch {
    value = EMPTY;
  }
  cache.set(key, { raw, value });
  return value;
}

function write(key: string, list: string[]) {
  memory.set(key, list);
  if (key === KEYS.compare) forgetCompare(list);
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* mémoire de la page seulement */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useLocalList(key: ListKey): string[] {
  return useSyncExternalStore(subscribe, () => snapshot(key), () => EMPTY);
}

/** Ajoute ou retire `slug`. Refus (`"max"`) si la liste est pleine : jamais un retrait silencieux d'un autre élément. */
export function toggleInList(key: ListKey, slug: string): "added" | "removed" | "max" {
  if (!SLUG.test(slug)) return "max";
  const list = snapshot(key);
  if (list.includes(slug)) {
    write(key, list.filter((s) => s !== slug));
    return "removed";
  }
  // Comparateur : la limite compte les emplacements, familles ET copies (« Comparer une autre variante »).
  if (list.length + (key === KEYS.compare ? liveCopies(list).length : 0) >= LIMITS[key]) return "max";
  write(key, [...list, slug]);
  return "added";
}

export function removeFromList(key: ListKey, slug: string) {
  write(key, snapshot(key).filter((s) => s !== slug));
}

export function clearList(key: ListKey) {
  write(key, []);
}

/** « Récemment consultés » : le plus récent d'abord, sans doublon, 12 au plus. */
export function rememberRecent(slug: string) {
  if (!SLUG.test(slug)) return;
  write(KEYS.recent, [slug, ...snapshot(KEYS.recent).filter((s) => s !== slug)].slice(0, LIMITS[KEYS.recent]));
}

/**
 * Comparateur par configuration (V5, 02 UX-C13). Chaque famille comparée a un emplacement (id = son slug) ; « Comparer une autre variante » ajoute une copie
 * (id « slug~n ») avec sa propre configuration (article, quantité saisie). Copies et configurations vivent en mémoire de la page, jamais stockées (comme la V5) ;
 * la limite de 4 compte les emplacements. Retirer une configuration ne retire pas les autres ; retirer la famille de la liste retire ses copies.
 */
export type CompareSlot = { id: string; slug: string };
export type CompareConfig = { key: string; qty: string };

let copies: CompareSlot[] = [];
let configs: Readonly<Record<string, CompareConfig>> = {};
let serial = 0;
let version = 0;
const EMPTY_SLOTS: CompareSlot[] = [];
const EMPTY_CONFIGS: Readonly<Record<string, CompareConfig>> = {};
const slugOf = (id: string) => id.split("~")[0]!;
const liveCopies = (list: readonly string[]) => copies.filter((c) => list.includes(c.slug));

function changed() {
  version += 1;
  window.dispatchEvent(new Event(EVENT));
}

/** La famille quitte le comparateur (ou la liste est vidée) : ses copies et ses configurations sont oubliées. */
function forgetCompare(list: readonly string[]) {
  copies = liveCopies(list);
  configs = Object.fromEntries(Object.entries(configs).filter(([id]) => list.includes(slugOf(id))));
  version += 1;
}

/** Les emplacements à comparer : une par famille de la liste, puis les copies, 4 au plus. */
export function compareSlots(list: readonly string[]): CompareSlot[] {
  return [...list.map((slug) => ({ id: slug, slug })), ...liveCopies(list)].slice(0, LIMITS[KEYS.compare]);
}

let slotsCache: { list: string[]; version: number; value: CompareSlot[] } | null = null;
function slotsSnapshot(): CompareSlot[] {
  const list = snapshot(KEYS.compare);
  if (slotsCache && slotsCache.list === list && slotsCache.version === version) return slotsCache.value;
  slotsCache = { list, version, value: compareSlots(list) };
  return slotsCache.value;
}

export function useCompareSlots(): CompareSlot[] {
  return useSyncExternalStore(subscribe, slotsSnapshot, () => EMPTY_SLOTS);
}

/** Les configurations de chaque emplacement (référence nouvelle à chaque changement). */
export const compareConfigs = (): Readonly<Record<string, CompareConfig>> => configs;

export function useCompareConfigs(): Readonly<Record<string, CompareConfig>> {
  return useSyncExternalStore(subscribe, compareConfigs, () => EMPTY_CONFIGS);
}

export function setCompareConfig(id: string, config: CompareConfig) {
  configs = { ...configs, [id]: config };
  changed();
}

/** Une autre configuration de la même famille, partant du même article et de la même quantité que `from` si donnés. Refus (`false`) si les 4 emplacements sont pris. */
export function copyCompareSlot(slug: string, from?: CompareConfig): boolean {
  const list = snapshot(KEYS.compare);
  if (!list.includes(slug) || compareSlots(list).length >= LIMITS[KEYS.compare]) return false;
  const id = `${slug}~${++serial}`;
  copies = [...copies, { id, slug }];
  if (from) configs = { ...configs, [id]: { ...from } };
  changed();
  return true;
}

/** Retire UNE configuration. L'emplacement de la famille, s'il a des copies, est repris par la première : la famille reste comparée. */
export function removeCompareSlot(id: string) {
  const { [id]: _gone, ...rest } = configs;
  if (copies.some((c) => c.id === id)) {
    copies = copies.filter((c) => c.id !== id);
    configs = rest;
    changed();
    return;
  }
  const first = copies.find((c) => c.slug === id);
  if (first) {
    const { [first.id]: moved, ...others } = rest;
    copies = copies.filter((c) => c !== first);
    configs = moved ? { ...others, [id]: moved } : others;
    changed();
    return;
  }
  removeFromList(KEYS.compare, id);
}
