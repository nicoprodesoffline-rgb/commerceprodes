"use client";

import { useState, type ReactNode } from "react";
import { KEYS, LIMITS, toggleInList, useCompareSlots, useLocalList } from "@/components/site/local-list";

/**
 * `icon` : le cercle de 34 px des cartes (V5 .cx-fav), dans une cible de 44 px ; le nom reste écrit pour les lecteurs d'écran, l'état est dit par `aria-pressed`.
 * `link` : lien texte avec icône des actions de la fiche (maquette V5 .pdp-utility, lot L3), sans cadre ; cible de 34 px de haut.
 * `action` : bouton encadré de 44 px (Q18-017 et 024 : fiche et « Ma sélection »).
 */
export type ListButtonVariant = "default" | "icon" | "link" | "action";

const ACTION = "inline-flex min-h-[44px] items-center gap-2 rounded-[2px] border px-4 text-[13px] font-semibold";

const HEART = <path d="M20.8 8.3c0 3.8-8.8 9.5-8.8 9.5S3.2 12.1 3.2 8.3a4.5 4.5 0 0 1 8.8-1.1 4.5 4.5 0 0 1 8.8 1.1Z" />;
const BARS = <path d="M4 19V9h5v10M10 19V5h5v14M16 19v-7h4v7M2 19h20" />;

function RoundButton({ on, label, title, onClick, children }: { on: boolean; label: string; title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} title={title} className="group inline-grid h-[44px] w-[44px] shrink-0 place-items-center" data-variant="icon">
      <span aria-hidden="true" className={`grid h-[34px] w-[34px] place-items-center rounded-full border bg-white ${on ? "border-brand text-brand" : "border-line text-ink-2 group-hover:border-ink-3"}`}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" fillOpacity={on ? 0.08 : 0} stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
      </span>
      <span className="sr-only">{label}</span>
    </button>
  );
}

/** Cœur « Ma sélection » (favoris du navigateur). Bouton à bascule : l'état est dit par `aria-pressed` et par le texte, jamais par la couleur seule. */
export function WishlistButton({ slug, name, compact = false, variant = "default" }: { slug: string; name: string; compact?: boolean; variant?: ListButtonVariant }) {
  const list = useLocalList(KEYS.wishlist);
  const on = list.includes(slug);
  const title = on ? "Retirer de ma sélection" : "Ajouter à ma sélection";
  if (variant === "icon") return <RoundButton on={on} label={`Ma sélection : ${name}`} title={title} onClick={() => toggleInList(KEYS.wishlist, slug)}>{HEART}</RoundButton>;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => toggleInList(KEYS.wishlist, slug)}
      title={title}
      className={variant === "action"
        ? `${ACTION} bg-white ${on ? "border-brand text-brand" : "border-line-strong text-ink hover:bg-surface"}`
        : variant === "link"
        ? `inline-flex min-h-[34px] items-center gap-1.5 text-xs ${on ? "text-brand" : "text-ink-2 hover:text-brand"}`
        : `inline-flex min-h-[34px] items-center gap-1.5 rounded-[9px] border px-2.5 text-xs font-medium ${on ? "border-signal bg-signal-subtle text-signal" : "border-line-strong bg-white text-ink-2 hover:bg-surface"}`}
    >
      <span aria-hidden="true">{on ? "♥" : "♡"}</span>
      <span className={compact ? "sr-only" : ""}>{on ? "Dans ma sélection" : "Ma sélection"}</span>
      <span className="sr-only"> : {name}</span>
    </button>
  );
}

/**
 * « Comparer » (au plus 4 configurations, familles et copies comprises). Plein : le refus est dit à côté du bouton (V5, 02 UX-C13), sans retirer une autre
 * configuration. Décocher une famille qui a d'autres configurations dans le comparateur : le premier clic prévient, le second retire tout (relecture PARCOURS P3).
 */
export function CompareButton({ slug, name, variant = "default" }: { slug: string; name: string; variant?: ListButtonVariant }) {
  const list = useLocalList(KEYS.compare);
  const slots = useCompareSlots();
  const [full, setFull] = useState(false);
  const [warned, setWarned] = useState(false);
  const on = list.includes(slug);
  const copies = slots.filter((s) => s.slug === slug).length - 1;
  const toggle = () => {
    if (on && copies > 0 && !warned) {
      setWarned(true);
      return;
    }
    setWarned(false);
    setFull(toggleInList(KEYS.compare, slug) === "max");
  };
  const bubble = variant === "icon" ? " absolute right-0 top-full z-10 w-max max-w-[16rem] rounded-[3px] border border-line bg-white p-2 shadow-lg" : "";
  const refusal = full && !on ? (
    <span role="alert" className={`mt-1 text-xs text-caution${bubble}`}>
      Maximum atteint : {LIMITS[KEYS.compare]} configurations à comparer. Retirez-en une pour en ajouter une autre.
    </span>
  ) : warned && on && copies > 0 ? (
    <span role="alert" className={`mt-1 text-xs text-caution${bubble}`} data-testid="compare-copies-warning">
      Ce produit a {copies + 1} configurations dans le comparateur : cliquez de nouveau pour toutes les retirer.
    </span>
  ) : null;
  if (variant === "icon") {
    return (
      <span className="relative inline-flex">
        <RoundButton on={on} label={`Comparer : ${name}`} title={on ? "Retirer du comparateur" : "Ajouter au comparateur"} onClick={toggle}>{BARS}</RoundButton>
        {refusal}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        aria-pressed={on}
        onClick={toggle}
        className={variant === "action"
          ? `${ACTION} ${on ? "border-ink bg-ink text-white" : "border-ink bg-white text-ink hover:bg-surface"}`
          : variant === "link"
          ? `inline-flex min-h-[34px] items-center gap-1.5 text-xs ${on ? "font-medium text-ink" : "text-ink-2 hover:text-brand"}`
          : `inline-flex min-h-[34px] items-center gap-1.5 rounded-[9px] border px-2.5 text-xs font-medium ${on ? "border-ink bg-ink text-white" : "border-line-strong bg-white text-ink-2 hover:bg-surface"}`}
      >
        <span aria-hidden="true">{on ? "✓" : "⊕"}</span>
        <span>{on ? "Comparé" : "Comparer"}</span>
        <span className="sr-only"> : {name}</span>
      </button>
      {refusal}
    </span>
  );
}
