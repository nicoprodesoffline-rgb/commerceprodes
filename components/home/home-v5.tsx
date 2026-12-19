import Link from "next/link";
import { CardPrice } from "@/components/catalog/catalog-card";
import { RailArrows } from "@/components/home/rail-arrows";
import { count } from "@/components/site/format";
import { MediaImage } from "@/components/site/media-image";
import type { FamilyPrice } from "@/lib/site-catalog/listing";
import type { UnpricedReason } from "@/lib/site-catalog/listing-price";

/**
 * Accueil V5, composition magazine F (spec 01 UX-C03, décisions EC A à D du 13/12) : services, campagne PRO-INTENS, offres du moment, index des
 * univers, rails grand format. Chaque pièce ne dessine que ce qu'on lui donne (contenus administrés, catalogue servi) ; vide, elle ne rend rien.
 * Aucun texte commercial, prix ou visuel inventé ; les prix sont ceux que le serveur retient.
 */
export type HomeFamily = { slug: string; name: string; imageSha: string | null; category: string | null };

const Arrow = ({ size = 18 }: { size?: number }) => <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12h15m-6-6 6 6-6 6" /></svg>;

/**
 * Services (§2) : deux colonnes égales, centrées. Livraison seulement si les réglages de la boutique la disent. « Devis sur mesure » mène au contact (décision
 * EC W) : la demande de devis exige au moins un article (devis libre bloqué par le contrat), la phrase ne promet donc pas de recherche ; « Nous contacter »
 * quand la demande en ligne est fermée. Titres en h2 (axe heading-order) : la section n'a pas d'autre titre, un h3 y sautait un niveau.
 */
export function Services({ delivery, deliveryHref, quoteClosed, facts }: { delivery: string; deliveryHref: string | null; quoteClosed: boolean; facts: string[] }) {
  const deliveryBody = (
    <>
      <svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d="M2 5h13v13H2zM15 10h4l3 4v4h-7" /><circle cx="6" cy="19" r="2" fill="white" /><circle cx="18" cy="19" r="2" fill="white" /></svg>
      <div><h2>{delivery}</h2>{deliveryHref && <p>Les conditions de livraison</p>}</div>
      {deliveryHref && <Arrow />}
    </>
  );
  return (
    <section className="services-wrap" aria-label="Nos services">
      <div className="services">
        {delivery !== "" && (deliveryHref ? <Link className="service" href={deliveryHref} data-testid="service-delivery">{deliveryBody}</Link> : <div className="service" data-testid="service-delivery">{deliveryBody}</div>)}
        <Link className="service" href="/contact" data-testid="service-quote">
          <svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16v13H10l-6 4zM8 8h8M8 12h5" /></svg>
          <div><h2>{quoteClosed ? "Nous contacter" : "Devis sur mesure"}</h2><p>Décrivez votre besoin, nous vous répondons.</p></div>
          <Arrow />
        </Link>
      </div>
      {facts.length > 0 && <ul className="services-facts" aria-label="En bref" data-testid="trust-bar">{facts.map((f) => <li key={f}>{f}</li>)}</ul>}
    </section>
  );
}

/** Campagne PRO-INTENS (§3) : grande couverture (1re famille) à gauche, deux panneaux à droite (2e famille ; 3e et 4e) ; tout mène à la gamme ou aux fiches réelles. */
export function Campaign({ title, families, total }: { title: string; families: HomeFamily[]; total: number }) {
  const [cover, detail, ...rest] = families;
  if (!cover) return null;
  const objects = rest.slice(0, 2);
  return (
    <section aria-label="Gamme PRO-INTENS" className="mag-section campaign" data-testid="home-campaign">
      <article className={`cover${detail ? "" : " alone"}`}>
        <div className="cover-copy">
          <span className="eyebrow">Notre gamme propriétaire</span>
          <h2>{title}</h2>
          <p>{cover.name}</p>
          <Link className="ed-link" href="/gamme-pro-intens">Découvrir la gamme <Arrow /></Link>
        </div>
        {cover.imageSha && <div className="cover-visual"><MediaImage sha256={cover.imageSha} alt={cover.name} width={960} /></div>}
      </article>
      {detail && (
        <div className="campaign-side">
          <article className="campaign-detail">
            {detail.imageSha && <div className="detail-visual"><MediaImage sha256={detail.imageSha} alt="" width={640} /></div>}
            <div className="detail-copy">
              <span className="eyebrow">{detail.category ? `PRO-INTENS® / ${detail.category}` : "PRO-INTENS®"}</span>
              <h3>{detail.name}</h3>
              <Link className="ed-link" href={`/famille/${detail.slug}`}>Voir le produit <Arrow /></Link>
            </div>
          </article>
          {objects.length > 0 && (
            <article className="campaign-range">
              <div className="range-copy">
                <span className="eyebrow">La gamme</span>
                <h3>{count(total)} produit{total > 1 ? "s" : ""} PRO-INTENS®</h3>
                <Link className="ed-link" href="/gamme-pro-intens">Voir les modèles <Arrow /></Link>
              </div>
              <div className="range-objects">
                {objects.map((f) => (
                  <Link key={f.slug} href={`/famille/${f.slug}`}>
                    {f.imageSha ? <MediaImage sha256={f.imageSha} alt="" width={320} /> : <span className="range-empty" />}
                    <span>{f.name}</span>
                  </Link>
                ))}
              </div>
            </article>
          )}
        </div>
      )}
    </section>
  );
}

/** Offres du moment (§4) : bande à gauche, rail compact de cartes à droite ; « offre sur certains modèles », jamais une remise calculée. */
export function OffersBelt({ title, deals }: { title: string; deals: (HomeFamily & { from: FamilyPrice; unpriced: UnpricedReason | null })[] }) {
  if (deals.length === 0) return null;
  return (
    <section aria-labelledby="home-offres" className="mag-section feature-belt" data-testid="home-offers">
      <div className="belt-copy">
        <span className="eyebrow">Sélection commerciale</span>
        <h2 id="home-offres">{title}</h2>
        <p>Retrouvez les produits proposés en promotion.</p>
        <Link className="ed-link light" href="/promotions">Toutes les promotions <Arrow /></Link>
      </div>
      <div className="belt-main">
        <div className="belt-bar"><span className="count">{count(deals.length)} produit{deals.length > 1 ? "s" : ""}</span><RailArrows target="home-deals" /></div>
        <div className="deal-rail" id="home-deals" tabIndex={0} role="region" aria-label={title}>
          {deals.map((d) => (
            <Link key={d.slug} className="deal-card" href={`/famille/${d.slug}`}>
              <div className="deal-photo"><MediaImage sha256={d.imageSha} alt="" width={320} /></div>
              <div className="deal-text"><strong>{d.name}</strong><span className="deal-note">Offre sur certains modèles</span><CardPrice from={d.from} unpriced={d.unpriced} /></div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Explorer le catalogue (§5) : index dense des univers, dans l'ordre qu'on lui donne (celui du bloc publié, sinon celui de la navigation publiée). */
export function UniverseIndex({ title, universes }: { title: string; universes: { key: string; name: string; imageShas?: string[]; chosen?: boolean }[] }) {
  if (universes.length === 0) return null;
  return (
    <section className="universe-index" aria-labelledby="home-univers" data-testid="home-universes">
      <div className="universe-head"><h2 id="home-univers">{title}</h2><Link className="ed-link" href="/catalogue">Tous les univers <Arrow /></Link></div>
      <div className="universe-grid">
        {universes.map((u, i) => (
          <Link key={u.key} className="universe-cell" href={`/categorie/${u.key}`} data-testid="universe-cell">
            <small aria-hidden="true">{String(i + 1).padStart(2, "0")}</small><b>{u.name}</b><Arrow size={15} />
            {u.imageShas && u.imageShas.length > 0 && <span className={u.chosen ? "universe-thumbs chosen" : "universe-thumbs"} aria-hidden="true">{u.imageShas.map((sha) => <span key={sha}><MediaImage sha256={sha} alt="" width={320} /></span>)}</span>}
          </Link>
        ))}
      </div>
    </section>
  );
}

const TONES = ["blue", "gold", "rose", "green"] as const;

/** Rail grand format (§6 sélections datées, §7 dernier rail) : cartes-liens vers les familles, sans prix ni produit de remplissage. */
export function BigRail({ id, title, eyebrow, families, dated = false }: { id: string; title: string; eyebrow?: string; families: HomeFamily[]; dated?: boolean }) {
  if (families.length === 0) return null;
  // Pas d'en-tête vide (contrôle SOURCES X) : sans titre publié, ni surtitre ni h2 ; le rail garde un nom accessible.
  const titled = title.trim() !== "";
  return (
    <section className={dated ? "dated-section" : "large-rail-section"} {...(titled ? { "aria-labelledby": `${id}-h` } : { "aria-label": "Sélection de produits" })} data-testid={dated ? "home-dated" : "home-rail"}>
      <div className="large-rail-heading">
        {titled && <div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h2 id={`${id}-h`}>{title}</h2></div>}
        <RailArrows target={id} size={17} />
      </div>
      <div className="large-rail" id={id} tabIndex={0} role="region" aria-label={titled ? title : "Sélection de produits"}>
        {families.map((f, i) => (
          <Link key={f.slug} className={`big-card ${TONES[i % TONES.length]}`} href={`/famille/${f.slug}`}>
            <div className="big-title">{f.category && <span className="eyebrow">{f.category}</span>}<h3>{f.name}</h3></div>
            <div className="big-visual"><MediaImage sha256={f.imageSha} alt="" width={480} /></div>
            <span className="ed-link">Voir le produit <span className="arr"><Arrow size={14} /></span></span>
          </Link>
        ))}
      </div>
    </section>
  );
}
