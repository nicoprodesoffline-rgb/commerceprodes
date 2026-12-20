"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { editorialSlug } from "@/lib/site-content/pages";
import type { PublishedPage } from "@/lib/site-content/pages";

export type ShopEntry = { href: string; label: string };

/**
 * Pages éditoriales publiées (`/p/…`) et, si on les passe, les univers de la boutique (Promotions, Nouveautés) ; absent quand il n'y a rien à montrer.
 * V5 (spec 01 UX-C02 §2.4, décision du pilote du 13/12) : la liste vit dans le pied de page, colonne « Informations » ; aucune entrée n'est perdue.
 */
export function UniverseBar({ entries, currentSlug, shopEntries = [] }: { entries: PublishedPage[]; currentSlug?: string; shopEntries?: ShopEntry[] }) {
  const pathname = usePathname();
  const activeSlug = currentSlug ?? (pathname?.startsWith("/p/") ? editorialSlug(pathname.slice(3).split("/"))?.slice(1) : undefined);
  if (entries.length === 0 && shopEntries.length === 0) return null;
  return (
    <nav aria-label="Univers" data-testid="universe-bar" className="site-footer-pages">
      <ul>
        {shopEntries.map(({ href, label }) => (
          <li key={href}>
            <Link href={href} aria-current={pathname === href ? "page" : undefined}>{label}</Link>
          </li>
        ))}
        {entries.map(({ slug, title }) => (
          <li key={slug}>
            <Link href={`/p/${slug.split("/").map(encodeURIComponent).join("/")}`} aria-current={slug === activeSlug ? "page" : undefined}>
              {title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
