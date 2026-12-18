"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/layout/icons";

export type MenuCategory = { key: string; name: string; children: MenuCategory[] };

/** Événement de la barre basse mobile : « Catalogue » ouvre ce menu et place le focus dans sa recherche (spec 01 UX-C02 §2.2). */
export const OPEN_CATALOGUE_EVENT = "prodes:open-catalogue";

type Flat = { key: string; name: string; parents: string; text: string };
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

function flatten(nodes: MenuCategory[], parents: string[] = []): Flat[] {
  return nodes.flatMap((n) => [
    { key: n.key, name: n.name, parents: parents.join(" / "), text: fold([...parents, n.name].join(" ")) },
    ...flatten(n.children, [...parents, n.name]),
  ]);
}

/**
 * Méga-menu « Nos produits » (Q18-010) de la V5 (spec 01 UX-C02 §2.2), sur la logique de divulgation existante : Entrée/Espace ouvre, Échap ferme et rend
 * le focus au bouton, clic extérieur ou sortie du focus ferme. Deux zones : univers à gauche, groupe actif à droite (catégories et sous-catégories),
 * recherche des rubriques au-dessus (accents, casse et espaces repliés, tous les mots dans le chemin complet). Survol d'un univers à la souris :
 * 110 ms, sans naviguer. Mobile (≤ 700 px) : vue des univers puis du groupe, avec retour. Catégories et ordre = ceux du DTO (aucun merchandising).
 */
export function CategoryMenu({ categories }: { categories: MenuCategory[] }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(categories[0]?.key ?? "");
  const [view, setView] = useState<"roots" | "group">("roots");
  const [query, setQuery] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const hover = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = useId();
  const all = useMemo(() => flatten(categories), [categories]);
  const tokens = fold(query).split(" ").filter(Boolean);
  const results = tokens.length ? all.filter((c) => tokens.every((t) => c.text.includes(t))) : [];

  function close(focus = true) {
    setOpen(false);
    setQuery("");
    if (focus) button.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onClick = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !button.current?.contains(t)) close(false);
    };
    document.addEventListener("keydown", onKey);
    // pointerdown plutôt que mousedown : sur iPhone, un toucher hors du menu n'émet pas toujours mousedown (SOURCES).
    document.addEventListener("pointerdown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onClick);
    };
  }, [open]);

  useEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [current]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      e.preventDefault();
      window.scrollTo({ top: 0 });
      setQuery("");
      setView("roots");
      setOpen(true);
      requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
    };
    window.addEventListener(OPEN_CATALOGUE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CATALOGUE_EVENT, onOpen);
  }, []);

  useEffect(() => () => clearTimeout(hover.current), []);

  if (categories.length === 0) return null;
  // Mobile (≤ 700 px) : changer de vue masque le contrôle focalisé ; sans relais, le navigateur perd le focus et le menu se fermerait (onBlur).
  // Le focus passe donc au bouton « Tous les univers » du groupe ouvert, puis revient à l'univers au retour ; ailleurs, il reste où il est.
  const keepFocus = (target: () => HTMLElement | null | undefined) => requestAnimationFrame(() => {
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && active.getClientRects().length > 0) return;
    target()?.focus({ preventScroll: true });
  });
  const pick = (key: string) => {
    setCurrent(key);
    setView("group");
    keepFocus(() => panel.current?.querySelector<HTMLElement>(`[id="${id}-${key}"] .mega-back`));
  };
  const back = () => {
    setView("roots");
    keepFocus(() => panel.current?.querySelector<HTMLElement>(`[aria-controls="${id}-${current}"]`));
  };
  const preview = (key: string) => {
    clearTimeout(hover.current);
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    hover.current = setTimeout(() => setCurrent(key), 110);
  };
  const navigate = () => close(false);

  return (
    <div
      className="site-catalogue"
      data-testid="category-menu"
      onBlur={(e) => {
        // Seul un focus qui part VERS un autre élément hors du menu (Tab) le ferme. Un blur sans destinataire n'est pas une sortie : Safari et iOS
        // ne focalisent pas un lien ou un bouton touché (le menu se fermerait avant le clic, sans naviguer), et un contrôle masqué par le changement
        // de vue mobile perd aussi son focus. Le clic ou le toucher à l'extérieur est traité par l'écouteur `pointerdown` ci-dessus.
        if (!open || e.relatedTarget === null || e.currentTarget.contains(e.relatedTarget as Node)) return;
        close(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (open) close(false);
          else { setView("roots"); setOpen(true); }
        }}
        className="site-catalogue-trigger"
      >
        <Icon name="menu" size={18} /> Nos produits <Icon name="down" size={15} className="site-chevron" />
      </button>
      <div
        ref={panel}
        id={id}
        hidden={!open}
        data-view={view}
        // Appuyer (souris ou toucher) sur une zone non interactive du panneau (marge, bord, barre de défilement) ne doit
        // pas déplacer le focus hors du menu (le champ de recherche le garde).
        onMouseDown={(e) => {
          if (!(e.target as HTMLElement).closest("a,button,input")) e.preventDefault();
        }}
        className="mega-panel"
      >
        <div className="mega-search-row">
          <div className="mega-search">
            <Icon name="search" />
            <input
              ref={search}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher une catégorie, un univers…"
              aria-label="Rechercher dans les rubriques"
              autoComplete="off"
              maxLength={100}
            />
            <span className="mega-count tabular" aria-live="polite">
              {tokens.length ? `${results.length} rubrique${results.length > 1 ? "s" : ""}` : `${all.length} rubrique${all.length > 1 ? "s" : ""}`}
            </span>
          </div>
          <button type="button" className="mega-close" onClick={() => close()} aria-label="Fermer le menu Nos produits">
            <Icon name="close" />
          </button>
        </div>
        {tokens.length > 0 ? (
          <div className="mega-results">
            {results.length > 0 ? (
              <ul className="mega-result-grid" data-level="1" aria-label="Rubriques correspondantes">
                {results.map((c) => (
                  <li key={c.key}>
                    <Link href={`/categorie/${c.key}`} onClick={navigate} className="mega-result">
                      <span><small>{c.parents || "Univers"}</small><strong>{c.name}</strong></span>
                      <Icon name="arrow" size={17} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mega-empty" role="status">Aucune rubrique correspondante.</p>
            )}
          </div>
        ) : (
          <div className="mega-browser">
            <div className="mega-univers">
              <p className="mega-col-label">Les univers</p>
              <ul className="mega-roots" data-level="1" aria-label="Univers produits">
                {categories.map((c) => (
                  <li key={c.key}>
                    <button
                      type="button"
                      onClick={() => pick(c.key)}
                      onPointerEnter={() => preview(c.key)}
                      onPointerLeave={() => clearTimeout(hover.current)}
                      aria-expanded={c.key === current}
                      aria-controls={`${id}-${c.key}`}
                      className={`mega-root${c.key === current ? " is-current" : ""}`}
                    >
                      <span>{c.name}</span>
                      <span className="mega-root-count tabular" aria-label={`${c.children.length} catégories`}>{c.children.length}</span>
                      <Icon name="chevron" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mega-main" ref={main}>
              {categories.map((c) => (
                <section key={c.key} id={`${id}-${c.key}`} className="mega-group" hidden={c.key !== current} aria-label={c.name}>
                  <button type="button" className="mega-back" onClick={back}>← Tous les univers</button>
                  <div className="mega-group-head">
                    <div>
                      <p>Nos produits / {c.name}</p>
                      <h2>{c.name}</h2>
                    </div>
                    <Link href={`/categorie/${c.key}`} onClick={navigate} className="mega-all">Voir tout l’univers <Icon name="arrow" size={17} /></Link>
                  </div>
                  {c.children.length > 0 && (
                    <ul className="mega-category-grid" data-level="2" aria-label={`Catégories de ${c.name}`}>
                      {c.children.map((ch) => (
                        <li key={ch.key} className="mega-category">
                          <Link href={`/categorie/${ch.key}`} onClick={navigate} className="mega-category-title">{ch.name}<Icon name="arrow" size={15} /></Link>
                          {ch.children.length > 0 && (
                            <ul data-level="3" aria-label={`Sous-catégories de ${ch.name}`}>
                              {ch.children.map((leaf) => (
                                <li key={leaf.key}>
                                  <Link href={`/categorie/${leaf.key}`} onClick={navigate} className="mega-leaf">{leaf.name}</Link>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          </div>
        )}
        <div className="mega-footer">
          <span>Accédez directement aux familles de produits.</span>
          <Link href="/catalogue" onClick={navigate} className="mega-all">Tout le catalogue <Icon name="arrow" size={16} /></Link>
        </div>
      </div>
    </div>
  );
}
