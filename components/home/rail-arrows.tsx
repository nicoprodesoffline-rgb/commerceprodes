"use client";

import { useEffect, useState } from "react";

const Arrow = ({ d, size }: { d: string; size: number }) => <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

/**
 * Flèches d'un rail de l'accueil (spec 01 UX-C03 §4 et §7) : défilent d'une largeur de rail, masquées quand rien ne déborde. Le rail reste défilable au
 * doigt et au clavier (il a son propre focus) ; sans script, pas de flèches. Le défilement suit la préférence de mouvement réduit.
 */
export function RailArrows({ target, size = 15 }: { target: string; size?: number }) {
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const el = document.getElementById(target);
    if (!el) return;
    const check = () => setOverflow(el.scrollWidth > el.clientWidth + 1);
    check();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [target]);
  if (!overflow) return null;
  const go = (dir: number) => {
    const el = document.getElementById(target);
    if (!el) return;
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * el.clientWidth, behavior: smooth ? "smooth" : "auto" });
  };
  return (
    <span className="rail-nav">
      <button type="button" className="rail-control" aria-controls={target} aria-label="Précédent" onClick={() => go(-1)}><Arrow d="M19 12H4m6-6-6 6 6 6" size={size} /></button>
      <button type="button" className="rail-control" aria-controls={target} aria-label="Suivant" onClick={() => go(1)}><Arrow d="M4 12h15m-6-6 6 6-6 6" size={size} /></button>
    </span>
  );
}
