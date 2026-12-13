"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/layout/icons";
import { MediaImage } from "@/components/site/media-image";
import { count } from "@/components/site/format";
import { useEffect, useId, useRef, useState } from "react";
import type { CategorySuggestion, Suggestion } from "@/lib/site-catalog/suggest";

type Answer = { results: Suggestion[]; total: number; categories?: CategorySuggestion[]; categoriesTotal?: number };

/**
 * Recherche instantanée de l'en-tête (T-T05) : dès 2 caractères et 0,2 s de pause, jusqu'à 5 rubriques (chemin et nom, avec leur nombre total) puis jusqu'à 8 familles
 * (image, nom, catégorie, prix tel que le serveur le retient) ; chaque lien est celui que donne le serveur (`href` : l'article exact pour une référence, V5 01 §2.3).
 * Entrée envoie le formulaire vers la page de résultats (sans script, c'est tout ce qui existe) ; Échap ou un clic à côté ferme ; la croix efface. Flèches : liste d'options
 * (combobox WAI-ARIA, `aria-activedescendant`). Le navigateur n'affiche que ce que le serveur renvoie ; il ne calcule aucun prix.
 */
export function LiveSearch() {
  const query = (useSearchParams().get("q") ?? "").slice(0, 100);
  const [value, setValue] = useState(query);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    setValue(query);
    setOpen(false);
  }, [query]);

  useEffect(() => {
    if (value.trim().length < 2) {
      setAnswer(null); setOpen(false); setBusy(false); setFailed(false);
      return;
    }
    setBusy(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/site/search?q=${encodeURIComponent(value.trim())}`, { signal: controller.signal, credentials: "same-origin" });
        // Corps lu même en erreur : laissé en plan, le navigateur garde la requête ouverte (escape.ui du 14/12).
        if (!r.ok) { await r.arrayBuffer().catch(() => undefined); if (controller.signal.aborted) return; throw new Error(String(r.status)); }
        setAnswer((await r.json()) as Answer);
        setFailed(false); setActive(-1); setOpen(document.activeElement === input.current);
      } catch (e) {
        if ((e as Error).name !== "AbortError") { setFailed(true); setAnswer(null); setOpen(document.activeElement === input.current); }
      } finally {
        setBusy(false);
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onDown); // iPhone : un toucher n'émet pas toujours mousedown
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const results = answer?.results ?? [];
  const categories = answer?.categories ?? [];
  const categoriesTotal = answer?.categoriesTotal ?? categories.length;
  // Une seule liste d'options pour le clavier : les rubriques d'abord, puis les familles, dans l'ordre affiché.
  const options = [...categories.map((c) => c.href), ...results.map((s) => s.href)];
  const optionId = (i: number) => `${listId}-o${i}`;
  const moreHref = `/recherche?q=${encodeURIComponent(value.trim())}`;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") { if (open) e.preventDefault(); /* le champ de recherche vide son contenu à Échap : ici Échap ferme seulement la liste */ setOpen(false); input.current?.focus(); return; }
    if (!open || options.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % options.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a <= 0 ? options.length - 1 : a - 1)); }
    else if (e.key === "Enter" && active >= 0 && options[active]) { e.preventDefault(); window.location.assign(options[active]!); }
  }

  return (
    <form ref={root} role="search" action="/recherche" method="get" onKeyDown={onKeyDown} className="site-search" data-testid="live-search">
      <label htmlFor="q-header" className="sr-only">Rechercher un produit</label>
      <div className="site-search-field">
        <input
          ref={input}
          id="q-header"
          name="q"
          type="search"
          maxLength={100}
          autoComplete="off"
          placeholder="Rechercher un produit, une référence, une catégorie"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => answer && setOpen(true)}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          className="site-search-input"
        />
        {value !== "" && (
          <button type="button" aria-label="Effacer la recherche" onClick={() => { setValue(""); input.current?.focus(); }} className="site-search-clear">×</button>
        )}
        <div id={listId} hidden={!open} className="site-suggestions" data-testid="live-search-panel">
          <p role="status" className="px-2 py-1 text-xs text-ink-3">
            {busy ? "Recherche…" : failed ? "Suggestions indisponibles : lancez la recherche avec Entrée." : answer && answer.total === 0 && categories.length === 0 ? `Aucun résultat pour « ${value.trim()} ».` : answer && answer.total === 0 ? "Aucune famille ne correspond." : answer ? `${count(answer.total)} famille${answer.total > 1 ? "s" : ""}` : ""}
          </p>
          <ul role="listbox" aria-label="Suggestions">
            {categories.length > 0 && (
              <li role="presentation" className="site-suggestion-heading">
                Catégories <span className="tabular">{categoriesTotal > categories.length ? `${categories.length} sur ${count(categoriesTotal)}` : count(categoriesTotal)}</span>
              </li>
            )}
            {categories.map((c, i) => (
              <li key={c.key} id={optionId(i)} role="option" aria-selected={i === active}>
                <Link href={c.href} onClick={() => setOpen(false)} className={`site-suggestion-category ${i === active ? "bg-surface" : ""}`}>
                  <span className="min-w-0">
                    <small>{c.path.length ? c.path.join(" / ") : "Univers"}</small>
                    <strong>{c.name}</strong>
                  </span>
                  <Icon name="arrow" size={16} />
                </Link>
              </li>
            ))}
            {categories.length > 0 && results.length > 0 && <li role="presentation" className="site-suggestion-heading">Produits</li>}
            {results.map((s, j) => { const i = categories.length + j; return (
              <li key={s.slug} id={optionId(i)} role="option" aria-selected={i === active}>
                <Link href={s.href} onClick={() => setOpen(false)} className={`flex items-center gap-3 px-2 py-2 hover:bg-surface ${i === active ? "bg-surface" : ""}`}>
                  <MediaImage sha256={s.imageSha ?? null} alt="" width={320} className="h-16 w-16 shrink-0 text-[10px]!" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.name}</span>
                    {s.category && <span className="block truncate text-xs text-ink-3">{s.category}</span>}
                    <span className="block text-xs text-ink-2">{s.priceText}</span>
                  </span>
                </Link>
              </li>
            ); })}
          </ul>
          {answer && answer.total > 0 && <Link href={moreHref} className="mt-1 flex min-h-[44px] items-center justify-center border-t border-line px-2 text-sm font-medium hover:bg-surface">Voir tous les résultats →</Link>}
        </div>
      </div>
      <button type="submit" aria-label="Rechercher" className="site-search-submit">
        <Icon name="search" size={21} />
      </button>
    </form>
  );
}
