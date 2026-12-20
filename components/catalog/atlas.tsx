import Link from "next/link";
import { CatalogCards, catalogCardData } from "@/components/catalog/catalog-card";
import { ArrowIcon } from "@/components/catalog/listing-layout";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { count } from "@/components/site/format";
import { MediaImage } from "@/components/site/media-image";
import type { Catalog, Family } from "@/lib/site-catalog/catalog";
import { familyPrice } from "@/lib/site-catalog/listing-price";
import type { Navigation, NavNode } from "@/lib/site-catalog/navigation";
import { orderRubric } from "@/lib/site-catalog/rubric-order";

/** Nombre de familles montrées sous un univers ; le total est toujours dit et la liste complète est à un lien (aucune limite cachée). */
export const ATLAS_FAMILIES = 8;

const Chevron = () => <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M9 6l6 6-6 6" /></svg>;

/**
 * Atlas D (spec 01 UX-C04) : naviguer avant d'acheter. À gauche les univers PUBLIÉS dans leur ordre (aucune liste figée) ; à droite l'univers choisi
 * (titre, introduction publiée, image de rubrique publiée ou fond neutre — jamais de photo de remplacement), ses catégories et sous-catégories
 * visibles (la navigation C0 : 3 niveaux, rubriques masquées exclues) avec leur nombre de familles (sous-arbre compris, comme l'ancienne barre latérale), puis ses premières familles avec le total et le lien vers la liste complète.
 */
export function Atlas({ catalog, nav, root, now, novelties }: { catalog: Catalog; nav: Navigation; root: NavNode; now: string; novelties: ReadonlySet<string> }) {
  const record = catalog.categories.find((c) => c.category_key === root.key);
  const productsHref = `/categorie/${root.key}?produits=1`;
  const bySlug = new Map(catalog.families.map((f) => [f.slug, f]));
  const families = orderRubric(nav.familySlugs(root.key).flatMap((slug) => { const f = bySlug.get(slug); return f ? [f] : []; }), root.key, now, novelties);
  const shown: Family[] = families.slice(0, ATLAS_FAMILIES);
  const cards = shown.map((f) => catalogCardData(f, { catalog, nav, now, novelties, price: familyPrice(catalog, f, now) }));
  const roots = nav.menu;
  const categories = nav.visibleChildren(root.key);
  return (
    <div className="cx-main" data-testid="atlas">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: "Catalogue", href: "/catalogue" }, { label: root.name }]} />
      <div className="cx-title"><div><h1>Le catalogue</h1><p>Explorez les univers, puis affinez votre choix de produits.</p></div></div>
      {roots.length > 0 && (
        <form action="/catalogue" method="get" className="cx-mobile-only" data-testid="atlas-mobile">
          <label className="min-w-0 flex-1"><span className="sr-only">Univers</span>
            <select name="univers" defaultValue={root.key}>{roots.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select>
          </label>
          <button type="submit" className="cx-action">Afficher</button>
        </form>
      )}
      <div className="cx-atlas">
        <aside aria-label="Univers">
          <div className="cx-atlas-heading"><h2>Univers</h2><span>{count(roots.length)}</span></div>
          <ul>
            {roots.map((r, i) => (
              <li key={r.key}>
                <Link href={`/categorie/${r.key}`} className={`cx-root${r.key === root.key ? " on" : ""}`} {...(r.key === root.key ? { "aria-current": "page" as const } : {})}>
                  <small aria-hidden="true">{String(i + 1).padStart(2, "0")}</small><span>{r.name}</span><Chevron />
                </Link>
              </li>
            ))}
          </ul>
        </aside>
        <div className="min-w-0">
          <section className="cx-atlas-feature" aria-labelledby="atlas-univers">
            <div className="cx-atlas-copy">
              <span className="cx-kicker">Univers</span>
              <h2 id="atlas-univers">{root.name}</h2>
              <p className="whitespace-pre-line">{record?.intro_text || "Parcourir les catégories et sous-catégories de cet univers."}</p>
              {root.subtreeFamilyCount > 0 && <Link href={productsHref} className="cx-link">Voir les produits de l&apos;univers <ArrowIcon /></Link>}
            </div>
            {record?.image_sha256
              ? <div className="cx-atlas-media"><MediaImage sha256={record.image_sha256} alt={root.name} width={640} /></div>
              : <div className="cx-atlas-neutral" aria-hidden="true">{root.name}</div>}
          </section>
          {categories.length > 0 && (
            <nav className="cx-category-panel" aria-label={`Catégories de ${root.name}`} data-testid="atlas-categories">
              {categories.map((c) => {
                const subs = nav.visibleChildren(c.key);
                return (
                  <div key={c.key} className="cx-atlas-cat">
                    <Link href={`/categorie/${c.key}`} className="cx-category"><b>{c.name}</b><span className="cx-count" data-testid="atlas-category-count">{count(c.subtreeFamilyCount)}</span><ArrowIcon size={14} /></Link>
                    {subs.length > 0 && <div className="cx-atlas-sub">{subs.map((s) => <Link key={s.key} href={`/categorie/${s.key}`}><span>{s.name}</span><span className="cx-count">{count(s.subtreeFamilyCount)}</span></Link>)}</div>}
                  </div>
                );
              })}
            </nav>
          )}
          <section className="cx-atlas-products" aria-labelledby="atlas-produits">
            <div className="cx-sectionhead">
              <h2 id="atlas-produits">Produits de l&apos;univers</h2>
              <span className="cx-small" data-testid="atlas-count">
                {families.length === 0 ? "Aucune famille publiée" : families.length > shown.length ? `${count(shown.length)} sur ${count(families.length)} familles` : `${count(families.length)} famille${families.length > 1 ? "s" : ""}`}
              </span>
            </div>
            {families.length === 0
              ? <p className="cx-empty-state">Aucun produit n&apos;est publié dans cet univers pour le moment. <Link href="/recherche" className="underline">Voir tout le catalogue</Link></p>
              : <CatalogCards cards={cards} label={`Produits de l'univers ${root.name}`} />}
            {families.length > shown.length && (
              <p className="mt-5"><Link href={productsHref} className="cx-action dark" data-testid="atlas-all">Voir les {count(families.length)} familles de l&apos;univers <ArrowIcon /></Link></p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
