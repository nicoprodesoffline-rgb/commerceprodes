"use client";

import { useEffect, useState } from "react";
import type { PriceGridRow } from "@/components/product/price-grid";
import type { SelectorAxis } from "@/components/product/variant-selector";
import type { FamilyItems, LookedUp } from "@/lib/site-catalog/family-lookup";

type SlugsRead<T> =
  | { status: "loading" }
  | { status: "ready"; families: T[]; missing: string[] }
  | { status: "unavailable" }
  | { status: "error" };

export type FamiliesState = SlugsRead<LookedUp>;

/** Une famille lue par E7 (GET /api/site/families/items) : la forme de la fiche (`BuyBoxItem`, `SelectorAxis`), plus caractéristiques publiques et lot X+Y. */
export type FamilyItemsJson = FamilyItems<PriceGridRow, SelectorAxis>;
export type FamilyItemsState = SlugsRead<FamilyItemsJson>;

/** Lecture au serveur de familles publiées par adresse (`path?slugs=…`) : 503 = catalogue indisponible, jamais une liste vide. */
function useSlugsRead<T>(path: string, slugs: string[]): SlugsRead<T> {
  const key = slugs.join(",");
  const [state, setState] = useState<SlugsRead<T>>({ status: "loading" });
  useEffect(() => {
    if (key === "") {
      setState({ status: "ready", families: [], missing: [] });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading" });
    fetch(`${path}?slugs=${encodeURIComponent(key)}`, { signal: controller.signal, credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) {
          // Corps d'erreur lu quand même : laissé en plan, le navigateur garde la requête ouverte (escape.ui du 14/12).
          await r.json().catch(() => null);
          if (controller.signal.aborted) return;
          if (r.status === 503) return setState({ status: "unavailable" });
          throw new Error(String(r.status));
        }
        const body = (await r.json()) as { families: T[]; missing: string[] };
        setState({ status: "ready", families: body.families, missing: body.missing });
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setState({ status: "error" });
      });
    return () => controller.abort();
  }, [path, key]);
  return state;
}

/** Familles publiées relues au serveur pour une liste d'adresses du navigateur (nom, image, prix « à partir de »…). Jamais un prix gardé localement. */
export function useFamilies(slugs: string[]): FamiliesState {
  return useSlugsRead<LookedUp>("/api/site/families", slugs);
}

/**
 * Articles de familles publiées relus au serveur (E7 : comparateur par configuration, studio), 4 au plus : axes, paliers retenus à l'instant serveur. Le prix d'une quantité vient toujours de l'aperçu serveur ; rien n'est gardé localement.
 */
export function useFamilyItems(slugs: string[]): FamilyItemsState {
  return useSlugsRead<FamilyItemsJson>("/api/site/families/items", slugs);
}
