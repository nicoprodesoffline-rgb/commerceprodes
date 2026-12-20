"use client";

import { headerTooTall } from "@/components/layout/header-fit";
import Link from "next/link";
import { useEffect } from "react";
import { CartDrawerButton } from "@/components/cart/cart-drawer";
import { Icon } from "@/components/layout/icons";
import { KEYS, useLocalList } from "@/components/site/local-list";

/** Nombre de familles de « Ma sélection » (mémoire du navigateur). Comme la V5 : rien à zéro dans l'en-tête, pastille « 0 » gardée dans la barre basse (`showZero`). */
export function SelectionCount({ className, showZero = false }: { className: string; showZero?: boolean }) {
  const n = useLocalList(KEYS.wishlist).length;
  if (n === 0 && !showZero) return null;
  return <span className={`tabular ${className}`} aria-label={`${n} famille${n > 1 ? "s" : ""} dans la sélection`}>{n}</span>;
}

/**
 * Les trois gestes de l'en-tête V5 (spec 01 UX-C02 §2.1) : Ma sélection, Devis express (Contact quand la demande en ligne est fermée), Panier.
 * Le panier garde son bouton et son tiroir ; il ne redirige pas. Sous 1050 px, pictogrammes seuls : le libellé reste le nom accessible.
 */
export function HeaderActions({ quoteHref }: { quoteHref: "/devis" | "/contact" }) {
  return (
    <div className="site-head-actions">
      <Link href="/favoris" className="site-head-action">
        <Icon name="heart" size={20} />
        <span className="site-action-label">Ma sélection</span>
        <SelectionCount className="site-fav-count" />
      </Link>
      <Link href={quoteHref} className="site-head-action">
        <Icon name="doc" size={20} />
        <span className="site-action-label">{quoteHref === "/devis" ? "Devis express" : "Nous contacter"}</span>
      </Link>
      <div className="site-head-cart">
        <CartDrawerButton />
      </div>
    </div>
  );
}

/** En-tête réduit au défilement (V5, app.js) : au-delà de 260 px on réduit, sous 40 px on rétablit ; seul le mobile (≤ 760 px) change d'aspect. */
export function HeaderCompaction() {
  useEffect(() => {
    const body = document.body.classList;
    const update = () => {
      if (window.scrollY < 40) body.remove("site-reduit");
      else if (window.scrollY > 260) body.add("site-reduit");
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    // Accessibilité : avec un texte agrandi, l'en-tête collant peut couvrir la fiche ; trop haut pour l'écran, il défile avec la page.
    const header = document.querySelector<HTMLElement>(".site-header");
    const fit = () => { if (header) body.toggle("site-entete-libre", headerTooTall(header.offsetHeight, window.innerHeight)); };
    const sizes = header && typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    if (header) sizes?.observe(header);
    window.addEventListener("resize", fit);
    fit();
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", fit);
      sizes?.disconnect();
      body.remove("site-reduit", "site-entete-libre");
    };
  }, []);
  return null;
}
