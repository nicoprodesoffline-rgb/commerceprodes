"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MediaImage } from "@/components/site/media-image";

export type HeroSlide = { title: string; text: string | null; href: string; linkLabel: string; imageSha: string | null };

const INTERVAL_MS = 8000;
/** Ce qui arrête le défilement (01 C03 §1) : le méga-menu « Catalogue » ouvert (son bouton, aria-expanded) ou le tiroir du panier ouvert (son dialog). */
export const OVERLAY_OPEN = '.site-catalogue-trigger[aria-expanded="true"], dialog[data-testid="cart-drawer"][open]';
const Arrow = ({ d }: { d: string }) => <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

/**
 * Hero de l'accueil V5 (spec 01 UX-C03 §1) : une diapo par bloc « hero » en cours, dans l'ordre publié (décision EC B). Image publiée en couverture sous
 * un voile, sinon fond sombre neutre (aucune photo empruntée). Avec au moins 2 diapos : précédent / suivant, points, Pause / Lecture ; défilement toutes
 * les 8 s, en boucle, jamais quand l'onglet est caché, le mouvement réduit demandé, la souris ou le focus dans le hero, le menu ou le panier ouverts, ou
 * après Pause. Hauteur fixe :
 * changer de diapo ne déplace pas la page. Sans script : la première diapo, sans commandes.
 */
export function HeroCarousel({ slides }: { slides: HeroSlide[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [ready, setReady] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const live = useRef<"off" | "polite">("off");
  const many = slides.length > 1;
  useEffect(() => setReady(true), []);
  useEffect(() => {
    if (!many) return;
    const check = () => setOverlay(document.querySelector(OVERLAY_OPEN) !== null);
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-expanded", "open"] });
    return () => observer.disconnect();
  }, [many]);
  useEffect(() => {
    if (!many || paused || held || overlay) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      live.current = "off";
      setIndex((i) => (i + 1) % slides.length);
    }, INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [many, paused, held, overlay, slides.length]);
  const slide = slides[index % slides.length];
  if (!slide) return null;
  const step = (delta: number) => { live.current = "polite"; setIndex((i) => (i + delta + slides.length) % slides.length); };
  return (
    <section
      className="hero full" aria-roledescription={many ? "carrousel" : undefined} aria-label="À la une" data-testid="hero"
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false); }}
    >
      {slide.imageSha && <MediaImage sha256={slide.imageSha} alt="" className="hero-image" width={1600} eager />}
      <div className="hero-copy" aria-live={live.current} aria-atomic="true" {...(many ? { "aria-roledescription": "diapositive", "aria-label": `${index + 1} sur ${slides.length}` } : {})}>
        <h1>{slide.title}</h1>
        {slide.text && <p>{slide.text}</p>}
        <Link href={slide.href} className="btn primary">{slide.linkLabel}<Arrow d="M4 12h15m-6-6 6 6-6 6" /></Link>
      </div>
      {many && ready && (
        <div className="hero-control" data-testid="hero-controls">
          <button type="button" className="circle" aria-label="Image précédente" onClick={() => step(-1)}><Arrow d="m15 6-6 6 6 6" /></button>
          <span className="dots" aria-hidden="true">{slides.map((_, i) => <i key={i} className={`dot${i === index ? " on" : ""}`} />)}</span>
          <button type="button" className="circle" aria-label="Image suivante" onClick={() => step(1)}><Arrow d="m9 6 6 6-6 6" /></button>
          <button type="button" className="hero-pause" aria-pressed={paused} aria-label={paused ? "Relancer le carrousel" : "Mettre en pause"} onClick={() => setPaused((p) => !p)}>{paused ? "Lecture" : "Pause"}</button>
        </div>
      )}
    </section>
  );
}
