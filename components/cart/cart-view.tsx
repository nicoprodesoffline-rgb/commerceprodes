"use client";

/**
 * Page panier : lignes (une par variante), quantités modifiables (chaque changement → nouvel aperçu serveur),
 * total serveur, bannière + blocage si le catalogue a changé, puis DEUX suites possibles (une seule primaire) :
 * « Passer commande » si toutes les lignes sont chiffrées, sinon « Demander un devis » seulement.
 */
import Link from "next/link";
import { useState } from "react";
import { AccountCartNotice } from "@/components/cart/account-cart-notice";
import { useCart } from "@/components/cart/cart-provider";
import { cartScreen } from "@/lib/site-accounts/cart-sync";
import { CartLines, PreviewProblem, StaleBanner } from "@/components/cart/cart-summary";
import { TaxTotals } from "@/components/cart/tax-totals";
import { quoteAllowed, useCartPreview } from "@/components/cart/use-cart-preview";
import { useCommerce } from "@/components/checkout/use-commerce";
import { QUOTE_REFUSED, startQuote } from "@/components/checkout/quote-draft";
import { useLineImages } from "@/components/cart/use-line-images";

export function CartView() {
  const { ready, ackSequence, acknowledge, setQuantity, remove, accountSync } = useCart();
  const { state, lines, refresh, stale } = useCartPreview();
  const commerce = useCommerce();
  const [quoteRefused, setQuoteRefused] = useState(false);
  const images = useLineImages(lines);

  if (!ready || (state.kind === "loading" && lines.length === 0)) return <p className="text-ink-3" role="status">Chargement du panier…</p>;
  const screen = cartScreen(accountSync.status, lines.length);
  if (screen === "loading") return <p className="text-ink-3" role="status">Chargement de votre panier…</p>;
  if (screen === "unavailable") {
    return (
      <div className="space-y-4" data-testid="cart-unavailable">
        <AccountCartNotice />
        <Link href="/" className="inline-flex h-[44px] items-center rounded-[9px] border border-ink bg-white px-4 font-medium hover:bg-surface">Parcourir le catalogue</Link>
      </div>
    );
  }
  if (state.kind === "empty" || lines.length === 0) {
    return (
      <div className="rounded-[14px] border border-line bg-white p-6" data-testid="cart-empty">
        <p>Votre panier est vide.</p>
        <Link href="/" className="mt-3 inline-flex h-[44px] items-center rounded-[9px] bg-brand hover:bg-brand-dark px-4 font-medium text-white">Parcourir le catalogue</Link>
      </div>
    );
  }
  const preview = state.kind === "ready" ? state.preview : null;
  const canOrder = !!preview && !stale && preview.accepted && !commerce.needsReconfirm;
  const canQuote = !!preview && !stale && quoteAllowed(preview);
  // 03 UX-C15/C16 : « Demander un devis » copie les lignes du panier dans le brouillon de devis (le panier ne change pas), puis ouvre /devis.
  // Copie refusée (plus de 200 lignes) : pas de navigation vers /devis sur un ancien brouillon ; le refus est dit ici.
  const toQuote = (e: React.MouseEvent) => {
    if (preview && startQuote(lines, ackSequence ?? preview.catalogue_sequence)) return;
    e.preventDefault();
    setQuoteRefused(true);
  };

  return (
    <div className="space-y-6">
      <AccountCartNotice />
      {state.kind === "ready" && stale && ackSequence !== null && <StaleBanner from={ackSequence} to={state.preview.catalogue_sequence} onAck={() => acknowledge(state.preview.catalogue_sequence)} />}
      {(state.kind === "unavailable" || state.kind === "refused" || state.kind === "network") && (
        <PreviewProblem kind={state.kind} codes={state.kind === "unavailable" ? [state.code] : state.kind === "refused" ? state.codes : ["NETWORK"]} onRetry={refresh} />
      )}
      {/* Panier B (V5, 03 UX-C15) : lignes à gauche, récapitulatif 370 px à droite (empilés sous 1050 px). */}
      <div className="tx">
      <div className="cart-layout">
      <div className="cart-lines">
        <CartLines lines={lines} preview={preview} loading={state.kind === "loading"} editable onQuantity={setQuantity} onRemove={remove} images={images} />
        <Link href="/" className="quiet-link">← Continuer mes achats</Link>
      </div>
      <aside className="cart-summary" aria-labelledby="cart-summary-h">
      <span className="overline">Votre commande</span>
      <h2 id="cart-summary-h">Récapitulatif</h2>
      {preview && commerce.state.kind === "ready" && <div className="overflow-hidden border border-line bg-white"><TaxTotals preview={preview} commerce={commerce.state.commerce} appointmentHint /></div>}
      {commerce.needsReconfirm && (
        <div role="alert" className="rounded-[14px] border-2 border-caution bg-white p-4" data-testid="commerce-changed">
          <p className="font-semibold">Les conditions de vente ont changé</p>
          <p className="mt-1 text-sm text-ink-2">Le taux de TVA ou les conditions de la boutique ne sont plus ceux que vous aviez vus : vérifiez le total ci-dessus avant de poursuivre.</p>
          <button type="button" onClick={commerce.acknowledge} className="mt-3 h-[44px] rounded-[9px] border border-ink bg-white px-4 font-medium hover:bg-surface">J&apos;ai vérifié le nouveau total</button>
        </div>
      )}
      <div aria-live="polite" className="text-sm text-ink-2" data-testid="cart-next-step">
        {state.kind === "loading" && "Vérification des prix…"}
        {preview && stale && "Envoi bloqué : vérifiez d'abord les nouveaux prix."}
        {preview && !stale && !preview.accepted && canQuote && "Certaines lignes sont sur devis ou sans prix en ce moment : seule une demande de devis est possible."}
        {preview && !stale && !canQuote && "Retirez ou remplacez les lignes signalées pour continuer."}
      </div>
      <div className="cart-actions">
        {canOrder ? (
          <>
            <Link href="/commande" className="inline-flex h-[46px] items-center justify-center bg-brand hover:bg-brand-dark px-5 font-semibold text-white" data-testid="go-order">Passer commande</Link>
            <Link href="/devis" onClick={toQuote} className="inline-flex h-[46px] items-center justify-center border border-ink bg-white px-5 font-semibold hover:bg-surface" data-testid="go-quote">Demander un devis</Link>
          </>
        ) : canQuote ? (
          <Link href="/devis" onClick={toQuote} className="inline-flex h-[46px] items-center justify-center bg-brand hover:bg-brand-dark px-5 font-semibold text-white" data-testid="go-quote">Demander un devis</Link>
        ) : (
          <span className="inline-flex h-[44px] items-center rounded-[9px] border border-dashed border-line-strong px-5 text-ink-3" aria-disabled="true">Suite indisponible</span>
        )}
      </div>
      {quoteRefused && <p role="alert" className="text-sm text-signal" data-testid="quote-refused">{QUOTE_REFUSED}</p>}
      </aside>
      </div>
      </div>
    </div>
  );
}
