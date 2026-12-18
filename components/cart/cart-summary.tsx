"use client";

/**
 * Récapitulatif des lignes et du total tels que SÉLECTIONNÉS PAR LE SERVEUR (aperçu) : partagé par panier, devis,
 * commande. Montants à droite, chiffres tabulaires, base fiscale explicite ; total = somme serveur des lignes chiffrées.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { MAX_QUANTITY, type DraftLine } from "@/components/cart/cart-provider";
import { bases } from "@/components/cart/use-cart-preview";
import { codeMessage, reportCodes } from "@/components/site/codes";
import { axesText, money, price, totalBasisLabel, uniformBasis } from "@/components/site/format";
import { packValue } from "@/lib/site-catalog/conditionnement";
import { lotText } from "@/lib/site-requests/amounts";
import { pricedTotal } from "@/components/cart/tax-totals";
import { shortRef } from "@/lib/site-catalog/short-ref";
import { lineMessages } from "@/lib/site-business/cart-minimum";
import { isUnpricedOnly } from "@/lib/site-catalog/quote-only";
import { COMMERCIAL_STATE_LABEL, commercialMessage } from "@/lib/site-catalog/commercial-state";
import { MediaImage } from "@/components/site/media-image";
import type { PreviewJson, PreviewLineJson } from "@/lib/site-business/client-types";

/** Le total toujours accompagné de sa base : celle des lignes si elle est unique, « non précisée » si aucune ligne chiffrée n'en porte, sinon les bases présentes, nommées (jamais un total nu). */
export function totalWithBasis(preview: PreviewJson): string {
  const lineBases = preview.lines.filter((l) => l.accepted && l.selection).map((l) => l.selection!.tax_basis_or_status);
  return `${money(preview.total_amount ?? "")} ${totalBasisLabel(lineBases)}`;
}

/**
 * Total du panier et du tiroir (décision (b) d'EC, recette visuelle du 13/12) : le MÊME montant que le récapitulatif (`pricedTotal`, appelée aussi par
 * `TaxTotals`). Base : « HT » seulement si toutes les lignes chiffrées sont HT ; bases mêlées ou non déclarées, aucune base affirmée (P2-1 PARCOURS, basis.ui).
 * `null`, l'écran écrit « — », seulement si aucune ligne n'est chiffrée ou si un `line_total` manque.
 */
export function pricedTotalWithBasis(preview: PreviewJson): string | null {
  const total = pricedTotal(preview);
  if (total === null) return null;
  const lineBases = preview.lines.filter((l) => l.accepted && l.selection).map((l) => l.selection!.tax_basis_or_status);
  return `${money(total)} ${totalBasisLabel(lineBases)}`.trimEnd();
}

/** Q18-036 : aucune phrase quand toutes les lignes chiffrées sont HT (la base est déjà écrite à côté de chaque montant). */
export function totalsNote(preview: PreviewJson): string | null {
  const b = bases(preview);
  if (b.size === 1 && b.has("HT")) return null;
  return "Montant indicatif : le devis confirme les conditions.";
}

function LineStatus({ pl }: { pl: PreviewLineJson | undefined }) {
  useEffect(() => {
    if (pl && !pl.accepted) reportCodes("cart-line", pl.error_codes);
  }, [pl]);
  if (!pl || pl.accepted) return null;
  const canonical = Object.values(pl.superseded_by ?? {})[0];
  // « Prix sur demande » se dit comme « sur devis » (rien d'anormal) ; « Temporairement indisponible » reste un empêchement de commander.
  const quoteOnly = (pl.error_codes.length === 1 && pl.error_codes[0] === "QUOTE_ONLY") || pl.commercial_state === "on_request";
  // Cercle 9, 9.8 et 9-Q2 : seul le minimum est nommé, jamais un multiple.
  const messages = lineMessages(pl, commercialMessage(pl.commercial_state, codeMessage));
  return (
    <p className={`mt-1 text-xs ${quoteOnly ? "text-ink-2" : "text-signal"}`} data-testid="line-problem" data-codes={pl.error_codes.join(" ")}>
      {messages.join(" ")}
      {canonical && (
        <>
          {" "}
          <Link href={`/article/${canonical}`} className="font-medium text-ink underline">Voir la nouvelle référence {shortRef(canonical)}</Link>
        </>
      )}
    </p>
  );
}

export function CartLines({
  lines,
  preview,
  loading,
  editable,
  onQuantity,
  onRemove,
  images,
}: {
  /** Image de famille par adresse (useLineImages) ; absent → pas de vignette ; adresse sans image → fond neutre. */
  images?: Record<string, string | null>;
  lines: DraftLine[];
  preview: PreviewJson | null;
  loading: boolean;
  editable: boolean;
  onQuantity?: (index: number, q: number) => void;
  onRemove?: (index: number) => void;
}) {
  const pls = preview && preview.lines.length === lines.length ? preview.lines : null;
  const priced = pls ? pls.filter((l) => l.accepted).length : 0;
  // Une seule base fiscale pour toutes les lignes chiffrées : dite une fois par le bandeau et sur le total ; sinon chaque ligne porte la sienne (friction 14).
  const common = pls ? uniformBasis(pls.filter((l) => l.accepted && l.selection).map((l) => l.selection!.tax_basis_or_status)) : ({ uniform: false } as const);
  // Panier B (V5 .cx-cart-line, 03 UX-C15) : produit (nom vers la fiche exacte, axes, référence, lot, motif), quantité (pas-à-pas + Retirer), montant de ligne
  // et prix de l'unité de vente dessous. États distincts : vérification « … », panne « non vérifiable », sur devis, prix non disponible, refus « — » (motif sur la ligne).
  return (
    <div className="space-y-2">
      <div className="cx-cart-lines" role="list" aria-label="Articles et quantités de votre panier">
        {lines.map((l, i) => {
          const pl = pls?.[i];
          const sel = pl?.accepted ? pl.selection : null;
          const pack = packValue(l.variant_axes) !== null;
          const qid = `cart-qty-${i}`;
          const state = loading ? "…" : !pls ? "non vérifiable" : sel ? null : pl?.commercial_state ? COMMERCIAL_STATE_LABEL[pl.commercial_state] : pl?.error_codes.length === 1 && pl.error_codes[0] === "QUOTE_ONLY" ? "sur devis" : pl && isUnpricedOnly(pl.error_codes) ? "prix non disponible" : null;
          return (
            <div key={`${l.public_item_key}-${i}`} role="listitem" data-testid="cart-line" className="cx-cart-line">
              <div className="cx-cart-product">
                {images && (
                  <div className="cx-cart-thumb" aria-hidden="true">
                    {images[l.family_slug] ? <MediaImage sha256={images[l.family_slug]!} alt="" width={240} className="[&>span]:hidden" /> : null}
                  </div>
                )}
                <div>
                  {/* Une vraie espace entre les blocs (écart (a)) : le texte lu (lecteur d'écran, copie, textContent) ne colle jamais le nom à la variante. */}
                  <Link href={`/famille/${l.family_slug}?article=${l.public_item_key}`} className="cx-cart-name inline-flex min-h-[44px] items-center underline-offset-2 hover:underline">{l.family_name}</Link>{" "}
                  <small>{axesText(l.axes)} · <span data-key={l.public_item_key}>Réf. {shortRef(l.public_item_key)}</span></small>{" "}
                  {pl?.lot && <small className="font-medium text-ink" data-testid="line-lot">{lotText(pl.lot)}</small>}
                  <LineStatus pl={pl} />
                </div>
              </div>
              <div className="cx-cart-qty">
                {editable && onQuantity ? (
                  <>
                    <QuantityStepper id={qid} quantity={l.quantity} name={l.family_name} detail={axesText(l.axes)} onQuantity={(q) => onQuantity(i, q)} onRemove={onRemove ? () => onRemove(i) : undefined} />
                    {onRemove && (
                      <button type="button" onClick={() => onRemove(i)} className="cx-remove">
                        Supprimer<span className="sr-only"> {l.family_name}, {axesText(l.axes)}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <span>{l.quantity} ×</span>
                )}
              </div>
              <div className="cx-cart-money tabular">
                <strong>{sel && pl?.line_total ? (common.uniform ? money(pl.line_total) : price(pl.line_total, sel.tax_basis_or_status)) : state === "…" ? "…" : "—"}</strong>{" "}
                {sel ? <small>{common.uniform ? money(sel.unit_amount) : price(sel.unit_amount, sel.tax_basis_or_status)} / {pack ? "conditionnement" : "unité"}</small>
                  : state && state !== "…" ? <small data-testid={state === "non vérifiable" ? "line-unverified" : undefined}>{state}</small> : null}
              </div>
            </div>
          );
        })}
      </div>
      <div className="cx-lines-total border-t border-line-strong bg-surface px-3 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-medium">
            {pls && priced < lines.length ? `Total des lignes chiffrées (${priced} sur ${lines.length})` : "Total"}
          </span>
          <span className="tabular text-lg font-semibold" data-testid="cart-total" aria-live="polite" aria-atomic="true">
            {loading ? "…" : !preview ? "non vérifiable" : pricedTotalWithBasis(preview) ?? "—"}
          </span>
        </div>
        {(!preview || totalsNote(preview)) && <p className="mt-1 text-xs text-ink-2" data-testid="totals-note">{preview ? totalsNote(preview) : "Montant indicatif : le devis confirme les conditions."}</p>}
      </div>
    </div>
  );
}

/** Quantité saisie : entier de 1 à MAX_QUANTITY, sinon `null` (jamais arrondie ni écrêtée). */
export function parseQuantity(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d{1,12}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= MAX_QUANTITY ? n : null;
}

export const QUANTITY_HELP = "Saisissez une quantité entière entre 1 et 1 000 000.";
export const QUANTITY_MAX_REACHED = "Quantité maximale : 1 000 000.";

/**
 * Pas-à-pas de quantité d'une ligne (V5 `pasAPas`, 03 UX-C15) : − / champ / +. Pendant la frappe rien n'est enregistré (relecture PARCOURS du 13/12) : la
 * quantité saisie ne s'enregistre qu'à la sortie du champ ou sur Entrée, et seulement si c'est un entier valable ; sinon la dernière quantité valable revient
 * et le message reste. Entrée ne soumet jamais le formulaire qui contient la ligne. « − » à 1 retire la ligne (V5) ; « + » au maximum ne change rien et le dit :
 * aucune quantité n'est écrêtée en silence. Le minimum de commande reste dit par la ligne (aperçu serveur), jamais deviné ici.
 */
export function QuantityStepper({ id, quantity, name, detail, onQuantity, onRemove }: { id: string; quantity: number; name: string; detail: string; onQuantity: (q: number) => void; onRemove?: () => void }) {
  const [raw, setRaw] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const shown = raw ?? String(quantity);
  const invalid = raw !== null && raw.trim() !== "" && parseQuantity(raw) === null;
  const message = invalid ? QUANTITY_HELP : notice;
  const commit = () => {
    if (raw === null) return;
    const n = parseQuantity(raw);
    setRaw(null);
    if (n === null) { setNotice(raw.trim() === "" ? null : QUANTITY_HELP); return; }
    setNotice(null);
    if (n !== quantity) onQuantity(n);
  };
  const step = (delta: 1 | -1) => {
    setRaw(null);
    if (delta === -1) {
      setNotice(null);
      if (quantity <= 1) onRemove?.();
      else onQuantity(quantity - 1);
      return;
    }
    if (quantity >= MAX_QUANTITY) setNotice(QUANTITY_MAX_REACHED);
    else { setNotice(null); onQuantity(quantity + 1); }
  };
  return (
    <div>
      <label htmlFor={id} className="text-xs text-ink-3 sm:sr-only">Quantité<span className="sr-only"> pour {name}, {detail}</span></label>
      {/* V5 (A8, C6, C10) : cadre carré de 36 px, cases de 38 px ; chaque bouton garde une boîte de 44 × 44 px, padding et marge négative de 5 px en hauteur
          et de 6 px vers l'extérieur (la garde mesure la boîte de l'élément), et ne peint que le carré visible (fond limité au contenu). Le champ fait 39 px
          au moins et s'élargit avec le nombre de chiffres (P2-1 PARCOURS : 1 000 000 lisible en entier). */}
      <div className="inline-flex h-9 items-center border border-line-strong bg-white" role="group" aria-label={`Quantité de ${name}`}>
        <button type="button" onClick={() => step(-1)} disabled={quantity <= 1 && !onRemove} aria-label={quantity <= 1 ? `Retirer ${name}` : `Diminuer la quantité de ${name}`} className="-my-[5px] -ml-[6px] h-[44px] w-[44px] bg-clip-content py-[5px] pl-[6px] hover:bg-surface disabled:opacity-50" data-testid="qty-minus">−</button>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={12}
          value={shown}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={message ? `${id}-msg` : undefined}
          onChange={(e) => { setRaw(e.target.value); setNotice(null); }}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
          style={{ width: `max(39px, calc(${Math.max(shown.length, 1)}ch + 14px))` }}
          className={`cx-qty-input tabular block h-[34px] border-x bg-white px-1 text-center ${invalid ? "border-signal shadow-[inset_0_0_0_1px_var(--color-signal)]" : "border-line-strong"}`}
        />
        <button type="button" onClick={() => step(1)} aria-label={`Augmenter la quantité de ${name}`} className="-my-[5px] -mr-[6px] h-[44px] w-[44px] bg-clip-content py-[5px] pr-[6px] hover:bg-surface" data-testid="qty-plus">+</button>
      </div>
      {message && <p id={`${id}-msg`} role="status" className="mt-1 text-xs text-signal">{message}</p>}
    </div>
  );
}

/** Bannière « catalogue mis à jour » : bloque devis et commande jusqu'à vérification explicite des nouveaux prix. */
export function StaleBanner({ from, to, onAck }: { from: number; to: number; onAck: () => void }) {
  return (
    <div role="alert" className="rounded-[14px] border-2 border-caution bg-white p-4" data-testid="cart-generation-changed">
      <p className="font-semibold">{from === to ? "Les prix doivent être vérifiés de nouveau" : "Le catalogue a été mis à jour"}</p>
      <p className="mt-1 text-sm text-ink-2">
        Les prix et les articles de votre panier ont changé. Vérifiez le récapitulatif avant de poursuivre votre demande de devis ou votre commande.
      </p>
      <button type="button" onClick={onAck} className="mt-3 h-[44px] rounded-[9px] border border-ink bg-white px-4 font-medium hover:bg-surface">
        J&apos;ai vérifié les nouveaux prix
      </button>
    </div>
  );
}

/** Aperçu indisponible / refusé / réseau : message honnête, panier conservé, réessai. */
export function PreviewProblem({ kind, codes, onRetry }: { kind: "unavailable" | "refused" | "network"; codes: string[]; onRetry: () => void }) {
  useEffect(() => reportCodes("cart-preview", codes), [codes]);
  return (
    <div role="alert" className="rounded-[14px] border-2 border-signal bg-white p-4" data-testid="preview-problem">
      <p className="font-semibold">
        {kind === "unavailable" ? "Prix momentanément indisponibles" : kind === "network" ? "Connexion indisponible" : "Certains articles doivent être vérifiés"}
      </p>
      <p className="mt-1 text-sm text-ink-2" data-codes={codes.join(" ")}>
        {codes.map(codeMessage).join(" ")} Votre panier est conservé sur cet appareil ; vous pourrez réessayer sans le recomposer.
      </p>
      <button type="button" onClick={onRetry} className="mt-3 h-[44px] rounded-[9px] border border-ink bg-white px-4 font-medium hover:bg-surface">
        Réessayer
      </button>
    </div>
  );
}
