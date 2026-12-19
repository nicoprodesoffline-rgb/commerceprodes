"use client";

import { useMemo } from "react";
import type { DraftLine } from "@/components/cart/cart-provider";
import { useFamilies } from "@/components/site/use-families";

/**
 * Vignettes des lignes (V5 .cx-cart-thumb, 03 UX-C15) : l'image publiée au niveau de la famille, relue au serveur par adresse de famille.
 * Rien d'inventé : famille absente, image absente, lecture en cours ou en panne → `null` (fond neutre). Lecture limitée par le serveur (20 familles).
 */
export function useLineImages(lines: DraftLine[]): Record<string, string | null> {
  const slugs = useMemo(() => [...new Set(lines.map((l) => l.family_slug))].sort(), [lines]);
  const families = useFamilies(slugs);
  return useMemo(() => {
    const out: Record<string, string | null> = {};
    if (families.status === "ready") for (const f of families.families) out[f.slug] = f.imageSha;
    return out;
  }, [families]);
}
