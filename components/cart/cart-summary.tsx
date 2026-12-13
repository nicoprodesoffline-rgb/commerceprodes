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
import { shortRef } from "@/lib/site-catalog/short-ref";
import { lineMessages } from "@/lib/site-business/cart-minimum";
import { isUnpricedOnly } from "@/lib/site-catalog/quote-only";
import type { PreviewJson, PreviewLineJson } from "@/lib/site-business/client-types";

/** Le total toujours accompagné de sa base : celle des lignes si elle est unique, « non précisée » si aucune ligne chiffrée n'en porte, sinon les bases présentes, nommées (jamais un total nu). */
export function totalWithBasis(preview: PreviewJson): string {
  const lineBases = preview.lines.filter((l) => l.accepted && l.selection).map((l) => l.selection!.tax_basis_or_status);
  return `${money(preview.total_amount ?? "")} ${totalBasisLabel(lineBases)}`;
}

export function totalsNote(preview: PreviewJson): string {
  const b = bases(preview);
  if (b.size === 1 && b.has("HT")) return "Montants hors taxes. Le devis confirme les conditions.";
  return "Montant indicatif : le devis confirme les conditions.";
}

function LineStatus({ pl }: { pl: PreviewLineJson | undefined }) {
  useEffect(() => {
    if (pl && !pl.accepted) reportCodes("cart-line", pl.error_codes);
  }, [pl]);
  if (!pl || pl.accepted) return null;
  const canonical = Object.values(pl.superseded_by ?? {})[0];
  const quoteOnly = pl.error_codes.length === 1 && pl.error_codes[0] === "QUOTE_ONLY";
  // Cercle 9, 9.8 et 9-Q2 : seul le minimum est nommé, jamais un multiple.
  const messages = lineMessages(pl, codeMessage);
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
}: {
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
  // Au moins une ligne est un conditionnement (lot, X+Y) : son montant est celui de l'article entier, la colonne ne dit pas « Prix unitaire ».
  const anyPack = lines.some((l) => packValue(l.variant_axes) !== null);
  return (
    <div className="space-y-2">
    <div className="overflow-hidden rounded-[14px] border border-line bg-white">
      <table className="tabular w-full border-collapse text-sm">
        <caption className="sr-only">Articles et quantités de votre panier</caption>
        <thead className="hidden bg-surface text-left text-xs text-ink-3 sm:table-header-group">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">Article</th>
            <th scope="col" className="px-3 py-2 font-medium">Quantité</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{anyPack ? "Prix" : "Prix unitaire"}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Total ligne</th>
            {editable && <th scope="col" className="px-3 py-2"><span className="sr-only">Action</span></th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const pl = pls?.[i];
            const sel = pl?.accepted ? pl.selection : null;
            const qid = `cart-qty-${i}`;
            return (
              <tr key={`${l.public_item_key}-${i}`} data-testid="cart-line" className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line px-3 py-3 sm:table-row sm:px-0 sm:py-0">
                <td className="col-span-2 min-w-0 sm:px-3 sm:py-3">
                  <Link href={`/famille/${l.family_slug}?article=${l.public_item_key}`} className="inline-flex min-h-[44px] items-center font-medium underline-offset-2 hover:underline">{l.family_name}</Link>
                  <span className="block text-xs text-ink-2">{axesText(l.axes)}</span>
                  {pl?.lot && <span className="block text-xs font-medium text-ink" data-testid="line-lot">{lotText(pl.lot)}</span>}
                  <span className="block font-mono text-xs text-ink-3" data-key={l.public_item_key}>Réf. {shortRef(l.public_item_key)}</span>
                  <LineStatus pl={pl} />
                </td>
                <td className="sm:px-3 sm:py-3">
                  {editable && onQuantity ? (
                    <QuantityStepper id={qid} quantity={l.quantity} name={l.family_name} detail={axesText(l.axes)} onQuantity={(q) => onQuantity(i, q)} onRemove={onRemove ? () => onRemove(i) : undefined} />
                  ) : (
                    <span><span className="text-xs text-ink-3 sm:hidden">Quantité </span>{l.quantity}</span>
                  )}
                </td>
                <td className="text-right sm:px-3 sm:py-3">
                  <span className="block text-xs text-ink-3 sm:hidden">{packValue(l.variant_axes) !== null ? "Prix" : "Prix unitaire"}</span>
                  {loading ? <span className="text-ink-3">…</span> : !pls ? <span className="text-ink-3" data-testid="line-unverified">non vérifiable</span> : sel ? (common.uniform ? money(sel.unit_amount) : price(sel.unit_amount, sel.tax_basis_or_status)) : <span className="text-ink-2">{pl?.error_codes.length === 1 && pl.error_codes[0] === "QUOTE_ONLY" ? "sur devis" : pl && isUnpricedOnly(pl.error_codes) ? "prix non disponible" : "—"}</span>}
                </td>
                <td className="text-right font-semibold sm:px-3 sm:py-3">
                  <span className="block text-xs font-normal text-ink-3 sm:hidden">Total ligne</span>
                  {loading ? <span className="font-normal text-ink-3">…</span> : !pls ? <span className="font-normal text-ink-3">—</span> : sel && pl?.line_total ? (common.uniform ? money(pl.line_total) : price(pl.line_total, sel.tax_basis_or_status)) : "—"}
                </td>
                {editable && onRemove && (
                  <td className="col-span-2 text-right sm:px-3 sm:py-3">
                    <button type="button" onClick={() => onRemove(i)} className="min-h-[44px] rounded-[9px] px-2 text-sm text-ink-2 underline hover:text-ink">
                      Retirer<span className="sr-only"> {l.family_name}, {axesText(l.axes)}</span>
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="border-t border-line-strong bg-surface px-3 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-medium">
            {pls && priced < lines.length ? `Total des lignes chiffrées (${priced} sur ${lines.length})` : "Total des lignes"}
          </span>
          <span className="tabular text-lg font-semibold" data-testid="cart-total" aria-live="polite" aria-atomic="true">
            {loading ? "…" : !preview ? "non vérifiable" : preview.total_amount ? totalWithBasis(preview) : "—"}
          </span>
        </div>
        <p className="mt-1 text-xs text-ink-2" data-testid="totals-note">{preview ? totalsNote(preview) : "Montant indicatif : le devis confirme les conditions."}</p>
      </div>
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
      <div className="inline-flex items-center" role="group" aria-label={`Quantité de ${name}`}>
        <button type="button" onClick={() => step(-1)} disabled={quantity <= 1 && !onRemove} aria-label={quantity <= 1 ? `Retirer ${name}` : `Diminuer la quantité de ${name}`} className="h-[44px] w-[44px] rounded-l-[9px] border border-line-strong bg-white hover:bg-surface disabled:opacity-50" data-testid="qty-minus">−</button>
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
          className={`tabular block h-[44px] w-20 border-y bg-white px-2 text-center ${invalid ? "border-signal" : "border-line-strong"}`}
        />
        <button type="button" onClick={() => step(1)} aria-label={`Augmenter la quantité de ${name}`} className="h-[44px] w-[44px] rounded-r-[9px] border border-line-strong bg-white hover:bg-surface" data-testid="qty-plus">+</button>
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
