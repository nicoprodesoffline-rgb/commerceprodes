"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CART_ADDED_EVENT, CartCount, MAX_QUANTITY, useCart, type CartRecall } from "@/components/cart/cart-provider";
import { pricedTotalWithBasis } from "@/components/cart/cart-summary";
import { quoteAllowed, useCartPreview, type PreviewState } from "@/components/cart/use-cart-preview";
import { previewCart } from "@/components/site/api";
import { useLineImages } from "@/components/cart/use-line-images";
import { QUOTE_REFUSED, startQuote } from "@/components/checkout/quote-draft";
import { codeMessage, codesMessage } from "@/components/site/codes";
import { MediaImage } from "@/components/site/media-image";
import { isUnpricedOnly, QUOTE_ONLY_CODE } from "@/lib/site-catalog/quote-only";
import { COMMERCIAL_STATE_LABEL, commercialMessage } from "@/lib/site-catalog/commercial-state";
import { lineMessages } from "@/lib/site-business/cart-minimum";
import type { PreviewLineJson } from "@/lib/site-business/client-types";
import { axesText, price } from "@/components/site/format";

/**
 * Tiroir du panier (V-E21) : s'ouvre au clic sur « Panier » de l'en-tête et à chaque ajout ; lignes par ordre alphabétique (famille, variante, total de ligne, − / +, retirer) ;
 * « Finaliser la commande » (ou « Demander un devis » quand une ligne n'a pas de prix) et « Voir le panier complet » ; fermeture par la croix, Échap ou un clic à côté.
 * `<dialog>` natif modal (focus gardé, rendu au bouton à la fermeture). Sans script, « Panier » est un lien vers la page panier. Les prix et le total sont ceux de l'aperçu serveur :
 * le navigateur n'en calcule aucun, et l'aperçu n'est demandé que tiroir ouvert.
 * DA6 (décision de l'Owner, 03/12) : après l'ajout d'un produit seul dont la famille a des accessoires, le tiroir s'ouvre sur « Ajouté au panier » : la ligne ajoutée,
 * « Souvent pris avec ce produit » (les accessoires de la famille, chacun avec « Ajouter aussi »), puis « Voir le panier complet » et « Finaliser la commande ».
 */
/** Ouvrir le tiroir SANS ajout (ex. bouton Panier de la barre basse) : événement distinct de l'ajout, le rappel d'accessoires n'apparaît jamais. */
export const CART_OPEN_EVENT = "prodes:cart-open";

/** Ouvre le tiroir ordinaire ; `opener` reçoit le focus à la fermeture (s'il a disparu, le bouton Panier de l'en-tête). */
export function openCartDrawer(opener: HTMLElement | null = null): void {
  window.dispatchEvent(new CustomEvent(CART_OPEN_EVENT, { detail: { opener } }));
}

export function CartDrawerButton() {
  const [open, setOpen] = useState(false);
  const [recall, setRecall] = useState<CartRecall | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cartLink = useRef<HTMLAnchorElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    const onAdded = (e: Event) => {
      const detail = (e as CustomEvent<{ opener?: HTMLElement | null; recall?: CartRecall | null }>).detail;
      opener.current = detail?.opener ?? null;
      setRecall(detail?.recall ?? null);
      setOpen(true);
    };
    const onOpen = (e: Event) => {
      opener.current = (e as CustomEvent<{ opener?: HTMLElement | null }>).detail?.opener ?? null;
      setRecall(null);
      setOpen(true);
    };
    window.addEventListener(CART_ADDED_EVENT, onAdded);
    window.addEventListener(CART_OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener(CART_ADDED_EVENT, onAdded);
      window.removeEventListener(CART_OPEN_EVENT, onOpen);
    };
  }, []);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const d = dialog.current;
    if (!d || typeof d.showModal !== "function") return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <Link
        ref={cartLink}
        href="/panier"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || typeof HTMLDialogElement === "undefined") return;
          e.preventDefault();
          opener.current = cartLink.current;
          setRecall(null);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        className="ml-auto inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-[9px] px-3 font-medium hover:bg-surface lg:ml-0"
        data-testid="cart-button"
      >
        Panier <CartCount />
      </Link>
      <dialog
        ref={dialog}
        aria-labelledby="tiroir-titre"
        onClose={() => {
          setOpen(false);
          setRecall(null);
          // Le focus revient à l'élément qui a ouvert le tiroir (« Ajouter au panier », ou le bouton Panier) ; s'il a disparu, au bouton Panier.
          const back = opener.current?.isConnected ? opener.current : cartLink.current;
          opener.current = null;
          setTimeout(() => back?.focus(), 0);
        }}
        onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
        className="m-0 ml-auto h-full max-h-none w-full max-w-md border-l border-line bg-white p-0 backdrop:bg-ink/40"
        data-testid="cart-drawer"
      >
        {open && (recall ? <RecallBody recall={recall} onClose={() => setOpen(false)} /> : <DrawerBody onClose={() => setOpen(false)} />)}
      </dialog>
    </>
  );
}

/**
 * État affiché d'une ligne (02 §9.2, 03 UX-C15, audit B06) : vérification en cours, panne (aperçu impossible), chiffrée, vrai « sur devis » (QUOTE_ONLY),
 * prix non disponible (PRICE_WINDOW_UNAVAILABLE, minimum nommé s'il y a lieu) ou refus (cause traduite). Une panne ou un refus n'est JAMAIS « sur devis ».
 */
export type DrawerLineState =
  | { kind: "checking" }
  | { kind: "outage" }
  | { kind: "priced"; amount: string }
  | { kind: "quote" }
  | { kind: "unpriced"; messages: string[] }
  | { kind: "commercial"; label: string; messages: string[] }
  | { kind: "refused"; messages: string[] };

export function drawerLineState(state: PreviewState, pl: PreviewLineJson | undefined): DrawerLineState {
  if (state.kind === "loading" || state.kind === "empty") return { kind: "checking" };
  if (state.kind !== "ready" || !pl) return { kind: "outage" };
  if (pl.accepted && pl.selection && pl.line_total) return { kind: "priced", amount: price(pl.line_total, pl.selection.tax_basis_or_status) };
  if (pl.error_codes.length === 1 && pl.error_codes[0] === QUOTE_ONLY_CODE) return { kind: "quote" };
  const messages = lineMessages(pl, commercialMessage(pl.commercial_state, codeMessage));
  // Lot E1 : « Prix sur demande » ou « Temporairement indisponible » (libellés de l'Owner, 18/12) ; jamais le « Prix non disponible » générique.
  if (pl.commercial_state && isUnpricedOnly(pl.error_codes)) return { kind: "commercial", label: COMMERCIAL_STATE_LABEL[pl.commercial_state], messages };
  return isUnpricedOnly(pl.error_codes) ? { kind: "unpriced", messages } : { kind: "refused", messages: messages.length ? messages : [codesMessage(pl.error_codes)] };
}

const CELL: Record<Exclude<DrawerLineState["kind"], "commercial">, string> = { checking: "Vérification…", outage: "Prix non vérifiable", priced: "", quote: "Sur devis", unpriced: "Prix non disponible", refused: "—" };

export function DrawerBody({ onClose }: { onClose: () => void }) {
  const { setQuantity, remove, ackSequence } = useCart();
  const [quoteRefused, setQuoteRefused] = useState(false);
  const { state, lines, stale, refresh } = useCartPreview();
  const images = useLineImages(lines);
  const preview = state.kind === "ready" ? state.preview : null;
  const order = lines.map((l, i) => ({ l, i })).sort((a, b) => a.l.family_name.localeCompare(b.l.family_name, "fr", { sensitivity: "base" }) || a.i - b.i);
  const canOrder = !!preview && !stale && preview.accepted;
  const canQuote = !!preview && !stale && quoteAllowed(preview);
  const outage = state.kind === "unavailable" || state.kind === "refused" || state.kind === "network";
  const priced = preview ? preview.lines.filter((l) => l.accepted && l.selection && l.line_total).length : 0;
  const totalLabel = preview && priced < lines.length ? `Total des lignes chiffrées (${priced} sur ${lines.length})` : "Total";
  const totalValue = state.kind === "loading" ? "Vérification des prix…" : outage ? "Non vérifiable" : preview ? pricedTotalWithBasis(preview) ?? "—" : "—";
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="tiroir-titre" className="text-lg font-semibold">Mon panier</h2>
        <button type="button" onClick={onClose} aria-label="Fermer le panier" className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-[9px] hover:bg-surface">×</button>
      </div>
      {lines.length === 0 ? (
        <div className="flex-1 p-4" data-testid="drawer-empty">
          <p className="font-medium">Votre panier est vide.</p>
          <Link href="/recherche" onClick={onClose} className="mt-3 inline-flex h-[44px] items-center rounded-[9px] bg-brand hover:bg-brand-dark px-4 font-medium text-white">Voir le catalogue →</Link>
        </div>
      ) : (
        <>
          <ul className="flex-1 divide-y divide-line overflow-y-auto" aria-label="Lignes du panier">
            {order.map(({ l, i }) => {
              const pl = preview?.lines[i];
              const st = drawerLineState(state, pl);
              return (
                <li key={`${l.public_item_key}-${i}`} className="space-y-2 px-4 py-3" data-testid="drawer-line" data-state={st.kind}>
                  {/* V5 (#tiroir .drawer-product) : vignette 82 px (64 px sous 760 px), nom, axes et avertissement en rouge dans la ligne, croix. */}
                  <div className="grid grid-cols-[82px_minmax(0,1fr)_44px] items-center gap-3 max-[760px]:grid-cols-[64px_minmax(0,1fr)_44px] max-[760px]:gap-2" data-testid="drawer-product">
                    <div className="grid aspect-square place-items-center overflow-hidden bg-surface" aria-hidden="true" data-testid="drawer-thumb">
                      {images[l.family_slug] ? <MediaImage sha256={images[l.family_slug]!} alt="" width={240} className="h-full w-full bg-transparent [&>span]:hidden" /> : null}
                    </div>
                    <div className="min-w-0">
                      <Link href={`/famille/${l.family_slug}?article=${encodeURIComponent(l.public_item_key)}`} onClick={onClose} className="inline-flex min-h-11 items-center font-medium hover:underline">{l.family_name}</Link>
                      <p className="text-xs text-ink-3">{axesText(l.axes)}</p>
                      {(st.kind === "unpriced" || st.kind === "refused" || st.kind === "commercial") && (
                        <p className={`text-xs ${pl?.commercial_state === "on_request" ? "text-ink-2" : "text-signal"}`} data-testid="drawer-line-problem" data-codes={pl?.error_codes.join(" ")}>{st.messages.join(" ")}</p>
                      )}
                    </div>
                    <button type="button" onClick={() => remove(i)} aria-label={`Retirer ${l.family_name} du panier`} className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[9px] text-ink-3 hover:bg-surface">×</button>
                  </div>
                  <div className="flex items-center justify-between gap-3 pl-[94px] max-[760px]:pl-[72px]">
                    {/* Pas-à-pas V5 (#tiroir .pas 32 × 34, .pas-champ 38 × 34) : carré ; boutons de 44 × 44 px gardés par padding et marge négative (6 px en hauteur, 12 px vers l'extérieur). */}
                    <div className="inline-flex h-[34px] items-center border border-line-strong bg-white" role="group" aria-label={`Quantité de ${l.family_name}`}>
                      <button type="button" aria-label="Diminuer la quantité" onClick={() => (l.quantity <= 1 ? remove(i) : setQuantity(i, l.quantity - 1))} className="-my-[6px] -ml-[12px] h-[44px] w-[44px] bg-clip-content py-[6px] pl-[12px] hover:bg-surface">−</button>
                      <span className="tabular inline-flex h-8 min-w-[38px] items-center justify-center border-x border-line-strong px-1 text-sm" aria-live="polite">{l.quantity}</span>
                      <button type="button" aria-label="Augmenter la quantité" onClick={() => setQuantity(i, Math.min(MAX_QUANTITY, l.quantity + 1))} className="-my-[6px] -mr-[12px] h-[44px] w-[44px] bg-clip-content py-[6px] pr-[12px] hover:bg-surface">+</button>
                    </div>
                    <p className={`tabular text-right text-sm ${st.kind === "priced" ? "font-semibold" : "text-ink-2"}`} data-testid="drawer-line-price">
                      {st.kind === "priced" ? st.amount : st.kind === "commercial" ? st.label : CELL[st.kind]}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="space-y-3 border-t border-line px-4 py-3">
            <p className="flex items-baseline justify-between gap-3 text-sm" data-testid="drawer-total">
              <span className="text-ink-2">{totalLabel}</span>
              <span className="tabular text-base font-semibold">{totalValue}</span>
            </p>
            {preview && priced < lines.length && canQuote && <p className="text-xs text-ink-2" data-testid="drawer-total-note">Les lignes sans prix seront chiffrées par le devis ; elles ne peuvent pas être commandées en ligne.</p>}
            {state.kind === "ready" && stale && <p role="alert" className="text-xs text-caution">Le catalogue a changé : vérifiez les prix dans le panier complet avant de continuer.</p>}
            {outage && (
              <div role="alert" className="space-y-2 text-xs text-caution" data-testid="drawer-outage">
                <p>Les prix ne peuvent pas être vérifiés pour le moment. Votre panier est conservé sur cet appareil.</p>
                <button type="button" onClick={refresh} className="inline-flex min-h-[44px] items-center rounded-[9px] border border-ink bg-white px-3 text-sm font-medium text-ink hover:bg-surface" data-testid="drawer-retry">Réessayer</button>
              </div>
            )}
            {/* V5 : « Voir le panier complet » en action principale, rouge plein et pleine largeur ; la suite (commande ou devis) dessous. */}
            <Link href="/panier" onClick={onClose} className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[2px] bg-brand px-4 font-semibold text-white hover:bg-brand-dark">Voir le panier complet</Link>
            <div className="flex flex-wrap gap-2">
              {canOrder ? (
                <Link href="/commande" onClick={onClose} className="inline-flex min-h-[44px] flex-1 items-center justify-center text-center rounded-[9px] bg-brand hover:bg-brand-dark px-3 py-2 text-sm font-semibold text-white" data-testid="drawer-order">Finaliser la commande →</Link>
              ) : canQuote ? (
                <Link href="/devis" onClick={(e) => { if (preview && startQuote(lines, ackSequence ?? preview.catalogue_sequence)) { onClose(); return; } e.preventDefault(); setQuoteRefused(true); }} className="inline-flex min-h-[44px] flex-1 items-center justify-center text-center rounded-[9px] bg-brand hover:bg-brand-dark px-3 py-2 text-sm font-semibold text-white" data-testid="drawer-quote">Demander un devis →</Link>
              ) : null}
            </div>
            {quoteRefused && <p role="alert" className="text-xs text-signal" data-testid="quote-refused">{QUOTE_REFUSED}</p>}
          </div>
        </>
      )}
    </div>
  );
}

/** DA6 : « Ajouté au panier », la ligne ajoutée, les accessoires à ajouter aussi, puis les deux suites. Un accessoire passe par l'aperçu serveur avant d'entrer. */
export function RecallBody({ recall, onClose }: { recall: CartRecall; onClose: () => void }) {
  const { add, ackSequence } = useCart();
  const [quoteRefused, setQuoteRefused] = useState(false);
  const { state, lines, stale } = useCartPreview();
  const preview = state.kind === "ready" ? state.preview : null;
  const canOrder = !!preview && !stale && preview.accepted;
  const canQuote = !!preview && !stale && quoteAllowed(preview);
  const [done, setDone] = useState<Record<string, "busy" | "added" | string>>({});
  // Audit B06 : un double clic part avant que le bouton ne soit grisé ; le verrou (hors rendu) garantit un seul ajout par accessoire.
  const taken = useRef(new Set<string>());
  async function addToo(s: CartRecall["suggestions"][number]) {
    const key = s.draft.public_item_key;
    if (taken.current.has(key)) return;
    taken.current.add(key);
    setDone((d) => ({ ...d, [key]: "busy" }));
    const r = await previewCart([{ public_item_key: key, variant_axes: s.draft.variant_axes, quantity: s.draft.quantity }]);
    const l = r.json?.lines?.[0];
    if (r.status === 200 && r.json && l && ((l.accepted && l.selection) || isUnpricedOnly(l.error_codes))) {
      add(s.draft, r.json.catalogue_sequence, { announce: false });
      setDone((d) => ({ ...d, [key]: "added" }));
    } else {
      taken.current.delete(key); // refusé : rien n'a été ajouté, un nouvel essai reste possible
      const codes = l?.error_codes?.length ? l.error_codes : r.network ? ["NETWORK"] : [r.json?.site_status ?? "TRANSPORT_ERROR"];
      setDone((d) => ({ ...d, [key]: `Rien n'a été ajouté. ${codesMessage(codes)}` }));
    }
  }
  return (
    <div className="flex h-full flex-col" data-testid="drawer-recall">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="tiroir-titre" className="text-lg font-semibold">Ajouté au panier</h2>
        <button type="button" onClick={onClose} aria-label="Fermer le panier" className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-[9px] hover:bg-surface">×</button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
        <div className="flex items-center gap-3 text-sm" data-testid="recall-added">
          <MediaImage sha256={recall.added.image_sha256} alt="" width={80} className="h-12 w-12 shrink-0 overflow-hidden border border-line bg-white object-contain [&>span]:hidden" />
          <p className="min-w-0 flex-1 font-medium">{recall.added.text}</p>
          {recall.added.amount && <p className="tabular shrink-0 font-semibold">{recall.added.amount}</p>}
        </div>
        {recall.suggestions.length > 0 && (
          <section aria-labelledby="souvent-h" className="rounded-[9px] border border-line-strong p-3">
            <h3 id="souvent-h" className="mb-2 text-sm font-semibold">Souvent pris avec ce produit</h3>
            <ul className="divide-y divide-line">
              {recall.suggestions.map((s) => {
                const st = done[s.draft.public_item_key];
                return (
                  <li key={s.draft.public_item_key} className="space-y-2 py-2" data-testid="recall-suggestion">
                    <div className="flex items-center gap-3 text-sm">
                      <MediaImage sha256={s.image_sha256} alt="" width={80} className="h-10 w-10 shrink-0 overflow-hidden border border-line bg-white object-contain [&>span]:hidden" />
                      <p className="min-w-0 flex-1">{s.name}</p>
                      <p className="tabular shrink-0">{s.price ?? (s.quoteOnly ? "Sur devis" : "Prix non disponible")}</p>
                    </div>
                    <div className="flex justify-end">
                      {st === "added" ? (
                        <p role="status" className="text-sm text-positive">✓ Ajouté : {s.draft.quantity} × {s.name}</p>
                      ) : (
                        <button type="button" disabled={st === "busy"} onClick={() => void addToo(s)} className="inline-flex min-h-[44px] items-center rounded-[9px] border border-line-strong bg-white px-3 text-sm font-medium hover:bg-surface disabled:opacity-50" data-testid="recall-add">
                          {st === "busy" ? "Vérification…" : "Ajouter aussi"}
                        </button>
                      )}
                    </div>
                    {st !== undefined && st !== "busy" && st !== "added" && <p role="alert" className="text-xs text-signal">{st}</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
        <Link href="/panier" onClick={onClose} className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[2px] bg-brand px-4 font-semibold text-white hover:bg-brand-dark">Voir le panier complet</Link>
        {canOrder ? (
          <Link href="/commande" onClick={onClose} className="inline-flex min-h-[44px] flex-1 items-center justify-center text-center rounded-[9px] bg-brand hover:bg-brand-dark px-3 py-2 text-sm font-semibold text-white" data-testid="drawer-order">Finaliser la commande →</Link>
        ) : canQuote ? (
          <Link href="/devis" onClick={(e) => { if (preview && startQuote(lines, ackSequence ?? preview.catalogue_sequence)) { onClose(); return; } e.preventDefault(); setQuoteRefused(true); }} className="inline-flex min-h-[44px] flex-1 items-center justify-center text-center rounded-[9px] bg-brand hover:bg-brand-dark px-3 py-2 text-sm font-semibold text-white" data-testid="drawer-quote">Demander un devis →</Link>
        ) : null}
        {quoteRefused && <p role="alert" className="basis-full text-xs text-signal" data-testid="quote-refused">{QUOTE_REFUSED}</p>}
      </div>
    </div>
  );
}
