"use client";

/**
 * Devis express (V5 « devis B », 03 UX-C16) : 01 Votre besoin, 02 Références et exemples, 03 Vos coordonnées, puis l'envoi.
 * Lignes = BROUILLON de devis (copie contrôlée venue de la fiche ou du panier, components/checkout/quote-draft.ts) ; le panier n'est jamais modifié ici.
 * Prix : aperçu serveur seulement ; refus, panne, « sur devis » et prix indisponible restent distincts. Envoi : POST /api/site/quote (Submitter : idempotence,
 * reçu seulement si durable). Réserves 04 isolées, sans faux succès : sans ligne exacte (devis libre) et exemples indicatifs → envoi en ligne BLOQUÉ.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useCart, type DraftLine } from "@/components/cart/cart-provider";
import { PreviewProblem, StaleBanner } from "@/components/cart/cart-summary";
import { TaxTotals, taxAmounts } from "@/components/cart/tax-totals";
import { belowMinimum, quoteAllowed, usePreview, type PreviewState } from "@/components/cart/use-cart-preview";
import { EMPTY_ADDRESS } from "@/components/checkout/address-fields";
import { ContactFields, EMPTY_CONTACT, ErrorSummary, contactBody, validateContact, type Contact } from "@/components/checkout/contact-fields";
import { useQuoteDraft, type QuoteRef } from "@/components/checkout/quote-draft";
import { ResultPanel } from "@/components/checkout/result-panel";
import { RECONFIRM, Submitter, type Outcome } from "@/components/checkout/submit";
import { useCommerce } from "@/components/checkout/use-commerce";
import { useAccountBook } from "@/components/checkout/account-book-prefill";
import { codeMessage } from "@/components/site/codes";
import { axesText, price } from "@/components/site/format";
import { useOpeningMetrics } from "@/components/site/use-opening-metrics";
import { lineMessages } from "@/lib/site-business/cart-minimum";
import { COMMERCIAL_STATE_LABEL, commercialMessage } from "@/lib/site-catalog/commercial-state";
import type { PreviewLineJson } from "@/lib/site-business/client-types";
import { DELIVERY_INCLUDED } from "@/lib/site-requests/amounts";
import { lineIdentity } from "@/lib/site-accounts/cart-sync";
import { shortRef } from "@/lib/site-catalog/short-ref";

const MESSAGE_MAX = 2000; // C0 : message du devis, 2 000 caractères (03 UX-C16)

export function QuoteFlow({ book: bookEnabled = false }: { book?: boolean }) {
  const cart = useCart();
  const quote = useQuoteDraft();
  const { state, lines, refresh, stale } = usePreview(quote.draft.lines, cart.ready, quote.draft.ack_sequence);
  const [contact, setContact] = useState<Contact>(EMPTY_CONTACT);
  const [message, setMessage] = useState("");
  const [tried, setTried] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [requiresReview, setRequiresReview] = useState(false);
  const sendLock = useRef(false);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // Devis reçu : le brouillon est vidé ; ce qu'on peut dire du panier est figé à l'envoi.
  const [quoteKept, setQuoteKept] = useState<{ sameAsCart: boolean; orderable: boolean } | null>(null);
  const [trap, setTrap] = useState(""); // champ piège : invisible, une personne ne le remplit jamais
  const submitter = useRef(new Submitter()).current;
  const commerce = useCommerce();
  const noop = () => {};
  useAccountBook(bookEnabled, "quote", { contact, delivery: EMPTY_ADDRESS, billing: EMPTY_ADDRESS, billingOther: false }, { setContact, setDelivery: noop, setBilling: noop, setBillingOther: noop });
  useOpeningMetrics("quote_start", lines.map((l) => l.public_item_key), cart.ready && state.kind === "ready" && commerce.state.kind === "ready");
  useEffect(() => {
    if (attempt > 0) document.getElementById("error-summary")?.focus();
  }, [attempt]);

  const preview = state.kind === "ready" ? state.preview : null;
  const shop = commerce.state.kind === "ready" ? commerce.state.commerce : null;
  const errors: Partial<Record<string, string>> = { ...validateContact(contact, message) };
  const needsReview = stale || requiresReview || commerce.needsReconfirm;
  const hasLines = lines.length > 0;
  const hasRefs = quote.draft.refs.length > 0;
  const allowed = !!preview && quoteAllowed(preview);
  // Réserves 04 (BLOCKED) : le contrat quote.requested exige au moins une ligne exacte et ne transporte pas d'exemples indicatifs.
  const blocked = !hasLines ? "free" : hasRefs ? "refs" : null;
  const canSend = !!shop && !!preview && allowed && !needsReview && blocked === null && !sending;

  if (outcome?.kind === "received") return <ResultPanel outcome={outcome} cartKept={quoteKept?.sameAsCart === true} cartOrderable={quoteKept?.orderable === true} />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sendLock.current) return;
    setTried(true);
    if (Object.keys(errors).length > 0) {
      setAttempt((n) => n + 1);
      return;
    }
    if (!canSend || !preview || !shop) return;
    sendLock.current = true;
    setSending(true);
    try {
      const result = await submitter.send(
        "/api/site/quote",
        {
          contract_version: "site_business.v1",
          kind: "quote_request",
          catalogue_sequence: quote.draft.ack_sequence ?? preview.catalogue_sequence,
          contact: contactBody(contact),
          message: message.trim() === "" ? null : message,
          lines: preview.lines.map((l) => ({
            public_item_key: l.public_item_key,
            variant_axes: l.variant_axes,
            quantity: l.quantity,
            displayed: l.accepted && l.selection ? { rate_id: l.selection.rate_id, unit_amount: l.selection.unit_amount } : null,
          })),
        },
        { commerce_sequence: shop.sequence, privacy_notice: shop.privacy.version, website: trap, total_ttc: taxAmounts(preview, shop, DELIVERY_INCLUDED).amounts.total_ttc },
      );
      setOutcome(result);
      if (result.kind === "received") {
        setQuoteKept({ sameAsCart: sameLines(lines, cart.lines), orderable: preview.accepted });
        quote.clear();
      } else if (result.kind === "refused" && result.codes.some((c) => RECONFIRM.has(c))) {
        setRequiresReview(true);
        refresh();
        commerce.refresh();
      }
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="v4-form" data-testid="quote-form">
      {outcome && <ResultPanel outcome={outcome} onRetry={outcome.kind === "network" ? undefined : () => setOutcome(null)} />}
      {needsReview && preview && <StaleBanner from={quote.draft.ack_sequence ?? preview.catalogue_sequence} to={preview.catalogue_sequence} onAck={() => { quote.acknowledge(preview.catalogue_sequence); commerce.acknowledge(); setRequiresReview(false); setOutcome(null); }} />}
      {tried && <ErrorSummary errors={errors} id="error-summary" />}

      <section aria-labelledby="q-besoin">
        <span className="form-step" aria-hidden="true">01</span>
        <h2 id="q-besoin">Votre besoin</h2>
        {/* DD (décision EC) : sans article précis, on le dit AVANT le champ, au lieu d'inviter à écrire puis de refuser en bas ; rien de la saisie ne part par l'adresse. */}
        {!hasLines && <p role="note" className="mb-3 text-sm" data-testid="quote-free-blocked">Sans article précis, <Link href="/contact" className="inline-target underline">écrivez-nous depuis la page contact</Link>. Ici, la demande de devis porte sur des articles du catalogue ou de votre panier.</p>}
        <label className="v4-field" htmlFor="f-message">
          <span>Décrivez les équipements recherchés, vos quantités, vos délais…</span>
          <textarea
            id="f-message"
            name="message"
            rows={5}
            placeholder="Ex. Nous recherchons 12 chaises rouges et une table pour notre salle municipale."
            value={message}
            aria-invalid={tried && errors.message ? true : undefined}
            aria-describedby={`f-message-hint${tried && errors.message ? " f-message-err" : ""}`}
            onChange={(e) => setMessage(e.target.value)}
          />
          <small id="f-message-hint" className="font-normal text-ink-3">{MESSAGE_MAX.toLocaleString("fr-FR")} caractères au maximum{hasLines ? " ; facultatif quand votre demande contient un article." : "."}</small>
          {tried && errors.message && <small id="f-message-err" className="form-error">{errors.message}</small>}
        </label>
      </section>

      <section aria-labelledby="q-refs">
        <span className="form-step" aria-hidden="true">02</span>
        <h2 id="q-refs">Références et exemples <small>Facultatif</small></h2>
        {hasLines && (
          <>
            <h3 className="mb-1 text-sm font-semibold">Récapitulatif</h3>
            <p className="mb-2 text-xs text-ink-3" data-testid="quote-draft-note">Ces articles sont une copie pour votre demande : les retirer ne change pas votre panier.</p>
            {state.kind !== "ready" && state.kind !== "loading" && state.kind !== "empty" && <PreviewProblem kind={state.kind} codes={state.kind === "unavailable" ? [state.code] : state.kind === "refused" ? state.codes : ["NETWORK"]} onRetry={refresh} />}
            <QuoteLines lines={lines} state={state} onRemove={quote.removeLine} />
            {preview && shop && <div className="mb-2 overflow-hidden border border-line"><TaxTotals preview={preview} commerce={shop} option={DELIVERY_INCLUDED} /></div>}
            {preview && !allowed && <p role="alert" className="form-error" data-testid="flow-blocked">Demande impossible : au moins un article est refusé ou sous le minimum de commande (voir sa ligne). Retirez la ligne, corrigez la quantité dans votre panier, puis « Reprendre les articles de mon panier ».</p>}
          </>
        )}
        {cart.lines.length > 0 && <CopyCartButton count={cart.lines.length} onCopy={() => quote.copyCart(cart.lines, cart.ackSequence)} />}
        <QuoteSearch exclude={quote.draft.refs.map((r) => r.family_slug)} onPick={(ref) => quote.addRef(ref)} />
        {quote.draft.refs.map((r) => (
          <div key={r.family_slug} className="quote-line" data-testid="quote-ref">
            <div><strong>{r.family_name}</strong><small>Exemple à discuter, variante et quantité à préciser.</small></div>
            <button type="button" onClick={() => quote.removeRef(r.family_slug)} aria-label={`Retirer ${r.family_name}`}>×</button>
          </div>
        ))}
      </section>

      <section aria-labelledby="q-coord">
        <span className="form-step" aria-hidden="true">03</span>
        <h2 id="q-coord">Vos coordonnées</h2>
        <ContactFields value={contact} onChange={setContact} errors={errors} showErrors={tried} hideLegend />
      </section>

      {shop && (
        <p className="mt-4 text-xs text-ink-3" data-testid="privacy-notice">
          {shop.privacy.text} <Link href="/confidentialite" className="inline-flex min-h-6 items-center underline" target="_blank">Politique de confidentialité</Link>
        </p>
      )}
      {/* Champ piège : invisible, hors de l'ordre de tabulation et ignoré des lecteurs d'écran ; seul un robot le remplit. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden", visibility: "hidden" }}>
        <label>Ne pas remplir<input type="text" name="website" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} /></label>
      </div>

      {commerce.state.kind === "network" && (
        <div role="alert" className="mt-4 text-sm" data-testid="shop-network">
          <button type="button" onClick={commerce.refresh} className="outline-v4">Réessayer</button>
        </div>
      )}
      <div className="form-bottom">
        <small role="status" aria-live="polite" data-testid="submit-status">
          {statusText({ sending, state, hasLines, blocked, needsReview, shop: commerce.state.kind })}
        </small>
        <button type="submit" className="v4-primary" disabled={!canSend} data-testid="submit">
          {sending ? "Envoi en cours…" : "Envoyer ma demande de devis"}
        </button>
      </div>
    </form>
  );
}

function statusText(s: { sending: boolean; state: PreviewState; hasLines: boolean; blocked: "free" | "refs" | null; needsReview: boolean; shop: "loading" | "ready" | "not_ready" | "network" }): string {
  if (s.sending) return "Envoi en cours…";
  if (s.blocked === "free") return "Envoi impossible sans article précis : ajoutez un article depuis le catalogue ou votre panier.";
  if (s.blocked === "refs") return "Les exemples ajoutés à titre indicatif ne peuvent pas encore être transmis en ligne : retirez-les ou citez-les dans votre besoin.";
  // Conditions de vente : chargement, panne (avec « Réessayer ») et vraiment non publiées sont trois états distincts (relecture SOURCES « BB »).
  if (s.shop === "loading") return "Chargement des conditions de vente…";
  if (s.shop === "network") return "Les conditions de vente ne se chargent pas pour le moment : rien n'a été envoyé.";
  if (s.shop === "not_ready") return "La demande en ligne n'est pas encore ouverte : les conditions de vente ne sont pas publiées. Rien n'a été enregistré.";
  if (s.state.kind === "loading") return "Vérification des prix…";
  if (s.state.kind !== "ready") return "Envoi suspendu : les prix ne peuvent pas être vérifiés pour le moment.";
  if (s.needsReview) return "Envoi bloqué : vérifiez d'abord les nouveaux prix.";
  return "";
}


/** Lignes exactes du brouillon (V5 .quote-line) : nom, axes et référence, « quantité × prix » selon l'aperçu, retrait. Aucun ancien prix montré comme confirmé. */
function QuoteLines({ lines, state, onRemove }: { lines: DraftLine[]; state: PreviewState; onRemove: (index: number) => void }) {
  const pls = state.kind === "ready" ? state.preview.lines : null;
  return (
    <div className="quote-lines">
      {lines.map((l, i) => {
        const pl = pls?.[i];
        return (
          <div key={lineIdentity(l)} className="quote-line" data-testid="cart-line" data-state={lineState(state, pl)}>
            <div>
              <strong>{l.family_name}</strong>
              <small>{axesText(l.axes)} · Réf. {shortRef(l.public_item_key)}</small>
              <span>{l.quantity} × <LinePrice state={state} pl={pl} /></span>
              {pl && !pl.accepted && !isQuoteOnly(pl) && <span className={belowMinimum(pl) || !isUnpriced(pl) ? "form-error" : "text-ink-2"} data-testid="line-problem" data-codes={pl.error_codes.join(" ")}>{lineMessages(pl, commercialMessage(pl.commercial_state, codeMessage)).join(" ")}</span>}
            </div>
            <button type="button" onClick={() => onRemove(i)} aria-label={`Retirer ${l.family_name} de la demande`}>×</button>
          </div>
        );
      })}
    </div>
  );
}

const isQuoteOnly = (pl: PreviewLineJson) => pl.error_codes.length === 1 && pl.error_codes[0] === "QUOTE_ONLY";
const isUnpriced = (pl: PreviewLineJson) => pl.error_codes.length === 1 && (pl.error_codes[0] === "PRICE_WINDOW_UNAVAILABLE" || pl.error_codes[0] === "QUOTE_ONLY");

function lineState(state: PreviewState, pl: PreviewLineJson | undefined): string {
  if (state.kind === "loading" || state.kind === "empty") return "checking";
  if (state.kind !== "ready" || !pl) return "outage";
  if (pl.accepted) return "priced";
  if (isQuoteOnly(pl)) return "quote";
  // Lot E1 (P2 de PARCOURS) : comme le panier et le tiroir, l'état commercial se dit avec le libellé de Nico.
  if (pl.commercial_state && isUnpriced(pl)) return "commercial";
  return isUnpriced(pl) ? "unpriced" : "refused";
}

function LinePrice({ state, pl }: { state: PreviewState; pl: PreviewLineJson | undefined }) {
  const kind = lineState(state, pl);
  if (kind === "checking") return <span className="text-ink-3">Vérification…</span>;
  if (kind === "outage") return <span className="text-ink-3">non vérifiable</span>;
  if (kind === "priced" && pl?.selection) return <span>{price(pl.selection.unit_amount, pl.selection.tax_basis_or_status)}</span>;
  if (kind === "quote") return <span>sur devis</span>;
  if (kind === "commercial" && pl?.commercial_state) return <span>{COMMERCIAL_STATE_LABEL[pl.commercial_state]}</span>;
  if (kind === "unpriced") return <span>prix non disponible</span>;
  return <span>—</span>;
}

/** Mêmes lignes exactes (article, axes, quantité), dans n'importe quel ordre. */
function sameLines(a: readonly DraftLine[], b: readonly DraftLine[]): boolean {
  const key = (l: DraftLine) => `${lineIdentity(l)}\u0001${l.quantity}`;
  const set = new Set(b.map(key));
  return a.length === b.length && set.size === b.length && a.every((l) => set.has(key(l)));
}

/** « Reprendre les articles de mon panier » (V5 quote-copy-cart) : copie explicite ; une ligne déjà présente n'est ni additionnée ni écrasée, le compte rendu le dit. */
function CopyCartButton({ count, onCopy }: { count: number; onCopy: () => { added: number; skipped: number; tooMany?: boolean } }) {
  const [said, setSaid] = useState("");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="outline-v4"
        data-testid="quote-copy-cart"
        onClick={() => {
          const r = onCopy();
          setSaid(r.tooMany ? "Rien n'a été repris : une demande compte 200 lignes au plus." : r.added === 0 ? "Toutes les lignes du panier sont déjà dans la demande." : `${r.added} ligne${r.added > 1 ? "s" : ""} reprise${r.added > 1 ? "s" : ""} du panier${r.skipped > 0 ? ` ; ${r.skipped} déjà présente${r.skipped > 1 ? "s" : ""}, quantité inchangée` : ""}.`);
        }}
      >
        Reprendre les articles de mon panier ({count})
      </button>
      <span role="status" className="text-xs text-ink-2">{said}</span>
    </div>
  );
}

type Found = { slug: string; name: string };

/**
 * « Ajouter un produit à titre indicatif » (V5 quote-search) : recherche serveur existante (GET /api/site/search, dès 2 caractères), cinq résultats au plus,
 * sélection explicite, aucune navigation. Un exemple est une famille, jamais un article chiffré ni une quantité.
 */
function QuoteSearch({ exclude, onPick }: { exclude: string[]; onPick: (ref: QuoteRef) => void }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "error" } | { kind: "done"; items: Found[] }>({ kind: "idle" });
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResult({ kind: "idle" }); return; }
    const ctrl = new AbortController();
    setResult({ kind: "loading" });
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/site/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal, credentials: "same-origin" });
        const j = (await r.json().catch(() => null)) as { results?: { slug?: unknown; name?: unknown }[] } | null;
        if (!r.ok || !Array.isArray(j?.results)) return setResult({ kind: "error" });
        setResult({ kind: "done", items: j.results.filter((x): x is Found => typeof x.slug === "string" && typeof x.name === "string") });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setResult({ kind: "error" });
      }
    }, 250);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [query]);
  const items = result.kind === "done" ? result.items.filter((f) => !exclude.includes(f.slug)).slice(0, 5) : [];
  return (
    <div className="quote-search">
      <label htmlFor="quote-search">Ajouter un produit à titre indicatif</label>
      <input id="quote-search" type="search" value={query} placeholder="Rechercher un produit…" autoComplete="off" onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
      {query.trim().length >= 2 && (
        <div className="quote-search-results" aria-live="polite" data-testid="quote-search-results">
          {result.kind === "loading" && <p>Recherche…</p>}
          {result.kind === "error" && <p>Recherche indisponible pour le moment.</p>}
          {result.kind === "done" && items.length === 0 && <p>Aucun produit correspondant.</p>}
          {items.map((f) => (
            <button key={f.slug} type="button" onClick={() => { onPick({ family_slug: f.slug, family_name: f.name }); setQuery(""); }}>
              <span>{f.name}</span><strong aria-hidden="true">+</strong><span className="sr-only">Ajouter à titre indicatif</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
