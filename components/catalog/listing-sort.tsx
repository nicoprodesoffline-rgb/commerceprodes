"use client";

import { SORTS, type SortKey } from "@/lib/site-catalog/listing";

/** Le tri reste associé aux filtres (attribut `form`), même lorsqu'il est affiché dans la barre d'outils ; sans script, « Appliquer » l'envoie avec eux. */
export function ListingSort({ formId, sort }: { formId: string; sort: SortKey }) {
  return (
    <label className="inline-flex min-w-0 items-center">
      <span className="sr-only">Trier par</span>
      <select
        name="tri"
        form={formId}
        defaultValue={sort}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="cx-action min-w-0"
        data-testid="listing-sort"
      >
        {SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
  );
}
