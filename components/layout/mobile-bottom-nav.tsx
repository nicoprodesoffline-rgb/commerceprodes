"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CART_ADDED_EVENT, CartCount } from "@/components/cart/cart-provider";
import { OPEN_CATALOGUE_EVENT } from "@/components/layout/category-menu";
import { SelectionCount } from "@/components/layout/header-actions";

/**
 * Barre de navigation basse du mobile (T-T04, V5 spec 01 UX-C02 §2.2) : Accueil, Catalogue, Sélection, Devis (Contact quand la demande en ligne
 * est fermée), Panier. « Catalogue » ouvre le méga-menu, focus dans sa recherche ; sans menu (catalogue indisponible), le lien mène au catalogue.
 * « Panier » ouvre le tiroir du panier, comme l'en-tête (spec 01 §2.2, 03 UX-C14) ; sans script, c'est un lien vers /panier.
 * Le panier garde son compteur (lignes du panier de ce navigateur). Masquée dès 768 px et à l'impression.
 */
export function MobileBottomNav({ quoteHref = "/devis" }: { quoteHref?: "/devis" | "/contact" }) {
  const pathname = usePathname();
  const tabs = [
    { href: "/", label: "Accueil" },
    { href: "/recherche", label: "Catalogue" },
    { href: "/favoris", label: "Sélection" },
    { href: quoteHref, label: quoteHref === "/devis" ? "Devis" : "Contact" },
    { href: "/panier", label: "Panier" },
  ];
  return (
    <nav aria-label="Navigation du bas" className="site-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden print:hidden" data-testid="bottom-nav">
      <ul className="flex">
        {tabs.map((t) => {
          const current = t.href === "/" ? pathname === "/" : pathname.startsWith(t.href);
          return (
            <li key={t.href} className="flex-1">
              <Link
                href={t.href}
                aria-current={current ? "page" : undefined}
                onClick={t.href === "/recherche" ? (e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                  const opening = new Event(OPEN_CATALOGUE_EVENT, { cancelable: true });
                  if (!window.dispatchEvent(opening)) e.preventDefault();
                } : t.href === "/panier" ? (e) => {
                  // Comme « Panier » de l'en-tête : ouvre le tiroir (focus rendu à cet onglet à la fermeture) ; sans script ou sans <dialog>, lien vers /panier.
                  if (e.metaKey || e.ctrlKey || e.shiftKey || typeof HTMLDialogElement === "undefined" || pathname === "/panier") return;
                  e.preventDefault();
                  window.dispatchEvent(new CustomEvent(CART_ADDED_EVENT, { detail: { opener: e.currentTarget, recall: null } }));
                } : undefined}
                className={`flex min-h-[56px] items-center justify-center gap-1 px-1 text-xs font-medium text-ink ${current ? "border-t-2 border-signal bg-signal-subtle" : "border-t-2 border-transparent"}`}
              >
                {t.label}
                {t.href === "/favoris" && <SelectionCount className="site-bottom-count" />}
                {t.href === "/panier" && <CartCount />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
