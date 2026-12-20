"use client";

/**
 * Détails de la fiche en onglets (V5, 02 UX-C11) : ligne fine, libellés 14 px, actif souligné de rouge. Par défaut le premier ; un clic ne change que le panneau
 * (jamais le panier ni la configuration). Clavier : flèches gauche et droite, Début, Fin (motif « onglets » de l'ARIA). Sans onglet, rien n'est rendu.
 */
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type ProductTab = { id: string; label: string; content: ReactNode };

export function ProductTabs({ tabs }: { tabs: readonly ProductTab[] }) {
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? "");
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  if (tabs.length === 0) return null;
  const index = Math.max(0, tabs.findIndex((t) => t.id === activeId));
  const active = tabs[index]!;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = tabs.length - 1;
    const next = event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    setActiveId(tabs[next]!.id);
    buttons.current[next]?.focus();
  }

  return (
    <div className="mt-10 min-w-0" data-testid="product-details">
      <div role="tablist" aria-label="Informations produit" className="flex gap-[35px] overflow-x-auto border-b border-line" onKeyDown={onKeyDown}>
        {tabs.map((t, n) => {
          const on = n === index;
          return (
            <button
              key={t.id}
              ref={(element) => { buttons.current[n] = element; }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={on}
              aria-controls="product-tab-panel"
              tabIndex={on ? 0 : -1}
              onClick={() => setActiveId(t.id)}
              className={`-mb-px h-[49px] shrink-0 border-b-2 text-sm ${on ? "border-[color:var(--color-brand,#a71c19)] font-medium text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      <section id="product-tab-panel" role="tabpanel" aria-labelledby={`tab-${active.id}`} className="py-5" data-testid={`tab-panel-${active.id}`}>
        {active.content}
      </section>
    </div>
  );
}
