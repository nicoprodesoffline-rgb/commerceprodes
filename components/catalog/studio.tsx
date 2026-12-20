"use client";

/**
 * Studio d'achat F (spec 01 UX-C06) : un aperçu NON modal, à droite des résultats, ouvert depuis une carte ou une ligne d'index ; la liste, ses filtres
 * et sa page restent en place. Données : la lecture E7 du serveur (`useFamilyItems`, PRODUIT), séparée produit / accessoires comme la fiche
 * (`splitAccessories`), variante d'ouverture `opening_key`. Le prix d'une quantité vient TOUJOURS de l'aperçu serveur (POST /api/site/cart/preview),
 * réponse périmée ignorée ; rien n'est calculé ni gardé ici.
 * Sans accessoire : « Ajouter au panier » si le serveur l'accepte (le tiroir s'ouvre, le catalogue reste), devis en second, contact si la demande en
 * ligne est fermée ; produit sur devis : devis seulement. Avec accessoires : aucun ajout partiel caché, « Configurer l'ensemble » et le devis passent
 * par la fiche complète, article et quantité transmis (`?article=…&quantite=…`). Sans script : la flèche de la carte reste un lien vers la fiche.
 * La carte ouverte est marquée par `aria-expanded` sur son bouton (état « selected » en CSS) ; Échap ou la croix ferment et rendent le focus.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { StudioContext, type StudioTarget } from "@/components/catalog/studio-open";
import { MAX_QUANTITY, useCart, type DraftLine } from "@/components/cart/cart-provider";
import { quoteAllowed } from "@/components/cart/use-cart-preview";
import { startQuote } from "@/components/checkout/quote-draft";
import { minimumQuantity, quantityMessage, readQuantity } from "@/components/product/minimum-quantity";
import { VariantSelector } from "@/components/product/variant-selector";
import { previewCart } from "@/components/site/api";
import { codeMessage, codesMessage } from "@/components/site/codes";
import { count, money, price } from "@/components/site/format";
import { tierQuantity } from "@/lib/site-catalog/tier-text";
import { CompareButton, WishlistButton } from "@/components/site/list-buttons";
import { MediaImage } from "@/components/site/media-image";
import { useFamilyItems, type FamilyItemsJson } from "@/components/site/use-families";
import { lotValue } from "@/lib/site-catalog/conditionnement";
import { isUnpricedOnly } from "@/lib/site-catalog/quote-only";
import { COMMERCIAL_STATE_LABEL, commercialStateOf } from "@/lib/site-catalog/commercial-state";
import { shortRef } from "@/lib/site-catalog/short-ref";
import { TYPE_AXIS, splitAccessories } from "@/lib/site-catalog/variant-choice";
import type { PreviewLineJson } from "@/lib/site-business/client-types";

const Arrow = ({ size = 15 }: { size?: number }) => <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;

/** Zone des résultats avec studio : les résultats (rendus au serveur) à gauche, le panneau à droite ; la carte ouverte est marquée. */
export function StudioArea({ children, quoteClosed }: { children: ReactNode; quoteClosed: boolean }) {
  const [current, setCurrent] = useState<StudioTarget | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLElement | null>(null);
  const open = useCallback((t: StudioTarget, from: HTMLElement | null) => { opener.current = from; setCurrent(t); }, []);
  const close = useCallback(() => {
    setCurrent(null);
    const back = opener.current;
    opener.current = null;
    setTimeout(() => back?.isConnected && back.focus(), 0);
  }, []);
  // Le panneau colle sous l'en-tête RÉEL (01 UX-C06 : « adapter à la hauteur réelle du header »), qui se compacte au défilement : sa hauteur est lue en direct.
  useEffect(() => {
    if (!current) return;
    const header = document.querySelector<HTMLElement>(".site-header");
    const el = panel.current;
    if (!header || !el || typeof ResizeObserver === "undefined") return;
    const sync = () => el.style.setProperty("--cx-panel-top", `${Math.round(header.getBoundingClientRect().height) + 16}px`);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(header);
    return () => observer.disconnect();
  }, [current]);
  useEffect(() => {
    if (!current) return;
    const el = panel.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    // Mobile (panneau dans le flux, au-dessus des résultats) : on le montre ; le mouvement réduit est respecté.
    if (window.matchMedia?.("(max-width: 1000px)").matches) el.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [current]);
  return (
    <StudioContext.Provider value={{ current, open }}>
      <div className={current ? "cx-studio" : undefined} data-testid="studio-area">
        <div className="min-w-0">{children}</div>
        {current && (
          <aside id="studio-panel" ref={panel} tabIndex={-1} className="cx-panel" aria-label="Aperçu d'achat" data-testid="studio-panel"
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
            <StudioPanel key={current.slug} target={current} onClose={close} quoteClosed={quoteClosed} />
          </aside>
        )}
      </div>
    </StudioContext.Provider>
  );
}

type Asked = { key: string; quantity: number };
type Quote = { state: "idle" } | ({ state: "loading" } & Asked) | ({ state: "line"; line: PreviewLineJson; sequence: number } & Asked) | ({ state: "error"; codes: string[] } & Asked);

function StudioPanel({ target, onClose, quoteClosed }: { target: StudioTarget; onClose: () => void; quoteClosed: boolean }) {
  const [attempt, setAttempt] = useState(0);
  // « Réessayer » remonte le chargeur : la lecture E7 est refaite (la clé des adresses, elle, ne change pas).
  return <StudioLoad key={attempt} target={target} onClose={onClose} quoteClosed={quoteClosed} retry={() => setAttempt((n) => n + 1)} />;
}

function StudioLoad({ target, onClose, quoteClosed, retry }: { target: StudioTarget; onClose: () => void; quoteClosed: boolean; retry: () => void }) {
  const read = useFamilyItems([target.slug]);
  const top = (
    <div className="cx-panel-top">
      <span>Aperçu d&apos;achat</span>
      <button type="button" className="cx-action icon cx-close" aria-label="Fermer l'aperçu" onClick={onClose} data-testid="studio-close">
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
  if (read.status === "loading") return <>{top}<p className="cx-panel-note" role="status">Chargement des modèles…</p></>;
  if (read.status !== "ready") {
    return (
      <>{top}
        <div className="cx-panel-note" role="alert">
          <p>{read.status === "unavailable" ? "Le catalogue est momentanément indisponible." : "Les modèles n'ont pas pu être chargés."}</p>
          <button type="button" className="cx-action" onClick={retry} data-testid="studio-retry">Réessayer</button>
          <Link href={`/famille/${target.slug}`} className="cx-link">Fiche complète <Arrow /></Link>
        </div>
      </>
    );
  }
  const family = read.families.find((f) => f.slug === target.slug);
  if (!family) return <>{top}<p className="cx-panel-note" role="status">Ce produit n&apos;est plus disponible au catalogue.</p></>;
  return <>{top}<StudioBody family={family} target={target} quoteClosed={quoteClosed} /></>;
}

/** Exporté pour les tests : le corps du panneau pour une famille lue. */
export function StudioBody({ family, target, quoteClosed }: { family: FamilyItemsJson; target: StudioTarget; quoteClosed: boolean }) {
  const router = useRouter();
  const { add } = useCart();
  const split = splitAccessories(family.schema, family.items);
  const items = split.items;
  const accessories = split.accessories.length;
  const [key, setKey] = useState(() => (items.some((i) => i.public_item_key === family.opening_key) ? family.opening_key! : items[0]?.public_item_key ?? ""));
  const item = items.find((i) => i.public_item_key === key) ?? items[0];
  const minimum = minimumQuantity(item?.rows ?? []);
  const [raw, setRaw] = useState(() => String(minimum));
  const [raised, setRaised] = useState<number | null>(null);
  const [quote, setQuote] = useState<Quote>({ state: "idle" });
  const [again, setAgain] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const verdict = readQuantity(raw, minimum, MAX_QUANTITY);
  const quantity = verdict.ok ? verdict.quantity : null;

  // Prix de la quantité : aperçu serveur différé de 300 ms ; seule la réponse à la demande COURANTE (article et quantité) compte.
  useEffect(() => {
    if (!item || quantity === null) { setQuote({ state: "idle" }); return; }
    const ctrl = new AbortController();
    const asked = { key: item.public_item_key, quantity };
    setQuote({ state: "loading", ...asked });
    const timer = setTimeout(async () => {
      try {
        const r = await previewCart([{ public_item_key: item.public_item_key, variant_axes: item.variant_axes, quantity }], ctrl.signal);
        if (ctrl.signal.aborted) return;
        const line = r.json?.lines?.[0];
        if (r.status === 200 && r.json && line) setQuote({ state: "line", line, sequence: r.json.catalogue_sequence, ...asked });
        else setQuote({ state: "error", codes: r.network ? ["NETWORK"] : r.json?.error_codes?.length ? r.json.error_codes : [r.json?.site_status ?? "TRANSPORT_ERROR"], ...asked });
      } catch { /* annulé */ }
    }, 300);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [item, quantity, again]);
  if (!item) return <p className="cx-panel-note" role="status">Ce produit est momentanément indisponible.</p>;

  const current = quote.state !== "idle" && quote.key === item.public_item_key && quote.quantity === quantity ? quote : null;
  const line = current?.state === "line" && current.line.public_item_key === item.public_item_key && current.line.quantity === quantity ? current.line : null;
  const priced = line && line.accepted && line.selection ? line : null;
  // Lot E2 (même règle que la fiche) : un article avec un état commercial ne va jamais au panier ; la mention remplace le prix, le devis reste possible.
  const itemState = commercialStateOf(item);
  const quoteOnly = itemState !== null || (!!line && !priced && isUnpricedOnly(line.error_codes));
  const pack = lotValue(item.variant_axes);
  // Même règle que la fiche : « Type : Produit » n'est plus écrit quand les accessoires sont à part.
  const typeLabel = split.schema.some((a) => a.axis === TYPE_AXIS) ? undefined : family.schema.find((a) => a.axis === TYPE_AXIS)?.label;
  const fiche = `/famille/${family.slug}?article=${encodeURIComponent(item.public_item_key)}${quantity !== null ? `&quantite=${quantity}` : ""}`;
  const tiers = item.rows.filter((r) => r.selected && r.unit_amount !== null);

  const choose = (next: string) => {
    setKey(next);
    setFeedback(null);
    const nextItem = items.find((i) => i.public_item_key === next);
    const nextMin = minimumQuantity(nextItem?.rows ?? []);
    const v = readQuantity(raw, nextMin, MAX_QUANTITY);
    if (!v.ok && quantity !== null) { setRaw(String(nextMin)); setRaised(nextMin); } else setRaised(null);
  };
  const step = (delta: number) => {
    const base = quantity ?? minimum;
    setRaw(String(Math.min(MAX_QUANTITY, Math.max(minimum, base + delta))));
    setRaised(null);
  };
  const draft = (q: number): DraftLine => ({
    public_item_key: item.public_item_key, variant_axes: item.variant_axes, quantity: q, family_name: family.name, family_slug: family.slug,
    axes: typeLabel === undefined ? item.axes : item.axes.filter((a) => a.label !== typeLabel),
  });

  async function act(toQuote: boolean, opener: HTMLElement | null) {
    if (quantity === null || busy) return;
    setBusy(true);
    setFeedback(null);
    const nothing = toQuote ? "Rien n'a été envoyé au devis." : "Rien n'a été ajouté.";
    try {
      const r = await previewCart([{ public_item_key: item!.public_item_key, variant_axes: item!.variant_axes, quantity }]);
      const l = r.json?.lines?.[0];
      if (r.network) return setFeedback({ ok: false, text: `${codeMessage("NETWORK")} ${nothing}` });
      if (r.status !== 200 || !r.json || !l) return setFeedback({ ok: false, text: `${codesMessage(r.json?.error_codes?.length ? r.json.error_codes : [r.json?.site_status ?? "TRANSPORT_ERROR"])} ${nothing}` });
      if (toQuote) {
        if (quoteAllowed(r.json) && startQuote([draft(quantity)], r.json.catalogue_sequence)) { router.push("/devis"); return; }
        return setFeedback({ ok: false, text: `${nothing} ${codesMessage(l.error_codes)}`.trim() });
      }
      if (!(l.accepted && l.selection)) return setFeedback({ ok: false, text: `${nothing} ${isUnpricedOnly(l.error_codes) ? "Ce produit est sur devis." : codesMessage(l.error_codes)}` });
      add(draft(quantity), r.json.catalogue_sequence, { announce: true, opener });
      setFeedback({ ok: true, text: `Ajouté au panier : ${count(quantity)} × ${family.name}.` });
    } finally {
      setBusy(false);
    }
  }

  const priceText = quantity === null ? quantityMessage(verdict.ok ? "integer" : verdict.reason, minimum)
    : itemState !== null ? COMMERCIAL_STATE_LABEL[itemState]
    : current === null || current.state === "loading" ? "Vérification…"
    : current.state === "error" ? "Prix non vérifiables"
    : priced ? price(priced.selection!.unit_amount, priced.selection!.tax_basis_or_status)
    : quoteOnly ? "Sur devis" : "Prix non disponible";
  const canAdd = !!priced && !busy;
  const canQuote = !!line && quantity !== null && (line.accepted || quoteOnly) && !busy;
  const image = item.own_image_sha256 ?? item.image_sha256 ?? family.image_sha256;

  return (
    <>
      <div className="cx-panel-head">
        <div className="cx-img"><MediaImage sha256={image} alt="" width={320} /></div>
        <div className="min-w-0">
          {target.category && <span className="cx-kicker">{target.category}</span>}
          <h2>{family.name}</h2>
          <p className="cx-small" data-testid="studio-ref">Réf. {shortRef(item.public_item_key)}</p>
          <Link href={fiche} className="cx-link" data-testid="studio-fiche">Fiche complète <Arrow /></Link>
        </div>
      </div>
      <div className="cx-panel-body">
        <div className="cx-sectionhead"><h3>Configuration</h3><span className="cx-small">{count(items.length)} modèle{items.length > 1 ? "s" : ""}</span></div>
        {split.schema.length > 0 && <div className="variant-grid"><VariantSelector options={split.schema} items={items} selectedKey={item.public_item_key} onSelect={choose} /></div>}
        <div className="cx-panel-buy">
          <div className="cx-buy-row">
            <div className="cx-price" aria-live="polite">
              <span className="cx-pre">{pack ? "Prix du conditionnement" : "Prix unitaire"}</span>
              <strong data-testid="studio-price" className={priced ? undefined : "cx-text"}>{priceText}</strong>
            </div>
            <label className="cx-qty-lab" htmlFor="studio-qty">
              Quantité{minimum > 1 ? ` (min. ${count(minimum)})` : ""}
              <span className="cx-q">
                <button type="button" aria-label="Diminuer la quantité" onClick={() => step(-1)} disabled={quantity !== null && quantity <= minimum}>−</button>
                <input id="studio-qty" type="text" inputMode="numeric" value={raw} onChange={(e) => { setRaw(e.target.value); setRaised(null); }} aria-invalid={!verdict.ok} data-testid="studio-qty" />
                <button type="button" aria-label="Augmenter la quantité" onClick={() => step(1)}>+</button>
              </span>
            </label>
          </div>
          {raised !== null && <p className="cx-small" role="status">Quantité portée au minimum de ce modèle : {count(raised)}.</p>}
          {current?.state === "error" && <p className="cx-small" role="alert">{codesMessage(current.codes)} <button type="button" className="cx-link" onClick={() => setAgain((n) => n + 1)}>Réessayer</button></p>}
          {tiers.length > 1 && (
            <div className="cx-tiers" style={{ gridTemplateColumns: `repeat(${tiers.length}, minmax(0, 1fr))` }} aria-label="Prix selon la quantité" role="list">
              {tiers.map((r) => (
                <div key={r.rate_id ?? r.tier_quantity} role="listitem" className={priced?.selection?.rate_id === r.rate_id ? "on" : undefined} {...(priced?.selection?.rate_id === r.rate_id ? { "aria-current": "true" as const } : {})}>
                  <small>{tierQuantity(r.quantity_min, r.quantity_max, pack)}</small><b>{money(r.unit_amount!)}</b>
                </div>
              ))}
            </div>
          )}
          {quantity !== null && quantity > 1 && priced?.line_total && (
            <div className="cx-total-line"><span>Sous-total</span><strong data-testid="studio-total">{price(priced.line_total, priced.selection!.tax_basis_or_status)}</strong></div>
          )}
          {accessories > 0 && (
            <div className="cx-acc" data-testid="studio-accessories">
              <div><strong>{count(accessories)} accessoire{accessories > 1 ? "s" : ""} du produit</strong><small>Choix et quantités dans la fiche complète ; aucun pré-coché.</small></div>
              <Link href={fiche} className="cx-link">Configurer <Arrow /></Link>
            </div>
          )}
          <div className="cx-panel-actions">
            {accessories > 0 ? (
              <>
                <Link href={fiche} className="cx-action red">Configurer l&apos;ensemble</Link>
                {quoteClosed ? <Link href="/contact" className="cx-action">Nous contacter</Link> : <Link href={fiche} className="cx-action">Demander un devis</Link>}
              </>
            ) : (
              <>
                {!quoteOnly && <button type="button" className="cx-action red" disabled={!canAdd} onClick={(e) => act(false, e.currentTarget)} data-testid="studio-add">Ajouter au panier</button>}
                {quoteClosed
                  ? <Link href="/contact" className="cx-action">Nous contacter</Link>
                  : <button type="button" className={`cx-action${quoteOnly ? " red" : ""}`} disabled={!canQuote} onClick={(e) => act(true, e.currentTarget)} data-testid="studio-quote">Demander un devis</button>}
              </>
            )}
          </div>
          {feedback && <p className="cx-small" role={feedback.ok ? "status" : "alert"} data-testid="studio-feedback">{feedback.text}</p>}
        </div>
      </div>
      <div className="cx-panel-bottom">
        <WishlistButton slug={family.slug} name={family.name} />
        <CompareButton slug={family.slug} name={family.name} />
      </div>
    </>
  );
}
