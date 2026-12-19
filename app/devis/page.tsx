import type { Metadata } from "next";
import { headers } from "next/headers";
import { turnstileSiteKey } from "@/lib/site-accounts/turnstile";
import Link from "next/link";
import { QuoteFlow } from "@/components/checkout/quote-flow";
import { accountBookEnabled } from "@/lib/site-accounts/book";
import { ClosedNotice, onlineRequestClosed } from "@/components/checkout/closed-notice";
import { MaintenanceClosed } from "@/components/layout/maintenance-banner";
import { getShopSettings } from "@/lib/site-shop/source";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import "@/components/checkout/transaction.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Demande de devis" };

/**
 * Devis express (V5 « devis B », 03 UX-C16) : intro et conseiller à gauche, formulaire 01/02/03 à droite ; empilés sur téléphone.
 * Le téléphone n'est affiché que s'il est publié dans les réglages de la boutique (aucune coordonnée en dur). Fermetures existantes conservées.
 */
export default async function QuotePage() {
  const { maintenance, phone } = await getShopSettings();
  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: "Devis express" }]} />
      <div className="tx v5-quote-b">
        <div className="quote-intro-v4">
          <span className="overline">Devis express</span>
          <h1>Parlez-nous de votre projet.</h1>
          {/* Règle DD (EC, 13/12) : tant que le devis libre est bloqué, l'intro ne promet pas de chercher sans référence ; le contact reste lié depuis l'encadré (Q18-031). */}
          <p>Demandez un devis pour des articles du catalogue ou de votre panier, et précisez votre besoin.</p>
        </div>
        <div className="quote-v4-layout">
          {maintenance.active ? <div className="v4-form"><MaintenanceClosed message={maintenance.message} /></div> : onlineRequestClosed() ? <div className="v4-form"><ClosedNotice /></div> : <QuoteFlow siteKey={turnstileSiteKey(process.env)} nonce={(await headers()).get("x-nonce") ?? undefined} book={accountBookEnabled()} />}
          <aside className="quote-v4-aside" aria-labelledby="conseiller-h">
            <span className="overline">Votre conseiller</span>
            <h2 id="conseiller-h">On s&apos;occupe de la recherche.</h2>
            <ol>
              <li><b>01</b><div><strong>Décrivez votre besoin</strong><p>Avec un article du catalogue ou de votre panier. Un besoin sans référence ? <Link href="/contact" className="inline-target underline">Écrivez-nous</Link>.</p></div></li>
              <li><b>02</b><div><strong>Nous recherchons pour vous</strong><p>Des solutions adaptées à votre projet.</p></div></li>
              <li><b>03</b><div><strong>Recevez une proposition</strong><p>Un devis sur mesure, sans obligation d&apos;achat.</p></div></li>
            </ol>
            <div className="quote-help">
              <span>Vous préférez échanger ?</span>
              {phone && <strong data-testid="shop-phone">{phone}</strong>}
              <Link href="/contact" className="v4-text-link">Nous contacter →</Link>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
