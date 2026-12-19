"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CART_ADDED_EVENT, MAX_QUANTITY, useCart } from "@/components/cart/cart-provider";
import { minimumQuantity, quantityMessage, readQuantity } from "@/components/product/minimum-quantity";
import { previewCart } from "@/components/site/api";
import { codeMessage, codesMessage, reportCodes } from "@/components/site/codes";
import { COMMERCIAL_STATE_LABEL } from "@/lib/site-catalog/commercial-state";
import { addWishlistToCart, type WishlistCartResult } from "@/components/site/wishlist-cart";
import { CarouselRow } from "@/components/site/carousel-row";
import { MediaImage } from "@/components/site/media-image";
import { shortRef } from "@/lib/site-catalog/short-ref";
import { CompareButton, WishlistButton } from "@/components/site/list-buttons";
import { axesText, basisLabel, count, money, price, unpricedLabel } from "@/components/site/format";
import { tierQuantity } from "@/lib/site-catalog/tier-text";
import { KEYS, LIMITS, clearList, copyCompareSlot, removeCompareSlot, rememberRecent, removeFromList, setCompareConfig, useCompareConfigs, useCompareSlots, useLocalList, type CompareConfig, type CompareSlot } from "@/components/site/local-list";
import { useFamilies, useFamilyItems, type FamilyItemsJson } from "@/components/site/use-families";
import { lotValue, packValue } from "@/lib/site-catalog/conditionnement";
import { TYPE_AXIS, splitAccessories } from "@/lib/site-catalog/variant-choice";
import type { PreviewLineJson } from "@/lib/site-business/client-types";
import type { LookedUp } from "@/lib/site-catalog/family-lookup";

function Status({ state, empty }: { state: { status: "loading" } | { status: "unavailable" } | { status: "error" } | { status: "ready"; families: readonly unknown[] }; empty: React.ReactNode }) {
  if (state.status === "loading") return <p role="status" className="text-ink-2">Chargement…</p>;
  if (state.status === "unavailable") return <p role="alert" className="rounded-[14px] border border-caution bg-white p-4">Le catalogue est momentanément indisponible. Votre sélection est conservée sur cet appareil.</p>;
  if (state.status === "error") return <p role="alert" className="rounded-[14px] border border-caution bg-white p-4">Impossible de charger les produits pour le moment. Votre sélection est conservée sur cet appareil ; réessayez dans un instant.</p>;
  if (state.families.length === 0) return <>{empty}</>;
  return null;
}

const emptyBox = (children: React.ReactNode) => <div className="rounded-[14px] border border-line bg-white p-6 text-ink-2">{children}</div>;

/** « Ma sélection » (favoris) : grille des familles retenues sur cet appareil. Les familles retirées du catalogue sont signalées, puis oubliées. */
export function WishlistView() {
  const list = useLocalList(KEYS.wishlist);
  const state = useFamilies(list);
  const gone = state.status === "ready" ? state.missing : [];
  const { add } = useCart();
  const [busy, setBusy] = useState(false);
  const adding = useRef(false);
  const [result, setResult] = useState<WishlistCartResult | null>(null);
  useEffect(() => {
    if (!result) return;
    reportCodes("wishlist", [...new Set([
      ...result.refused.flatMap(({ codes }) => codes),
      ...(result.failed.length > 0 ? ["NETWORK"] : []),
    ])]);
  }, [result]);

  async function onAddAll() {
    if (state.status !== "ready" || adding.current) return;
    const opener = document.activeElement;
    adding.current = true;
    setBusy(true);
    setResult(null);
    try {
      const next = await addWishlistToCart(state.families, previewCart, add);
      setResult(next);
      if (next.added > 0) window.dispatchEvent(new CustomEvent(CART_ADDED_EVENT, { detail: { opener } }));
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="wishlist-view">
      <h1>Ma sélection ({list.length})</h1>
      {state.status === "ready" && state.families.length >= 2 && (
        <button type="button" onClick={onAddAll} disabled={busy} className="min-h-[44px] rounded-[9px] bg-brand px-4 font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? "Vérification…" : "Ajouter tout au panier"}
        </button>
      )}
      <div aria-live="polite" aria-busy={busy} className="space-y-2 text-sm">
        {result && <>
          <p>{result.added} ajouté{result.added > 1 ? "s" : ""}, {result.refused.length} non ajouté{result.refused.length > 1 ? "s" : ""}.</p>
          {result.unpriced > 0 && <p>{result.unpriced} ajouté{result.unpriced > 1 ? "s" : ""} sans prix : seule une demande de devis sera possible pour ces produits.</p>}
          {result.refused.length > 0 && <ul className="space-y-1">
            {result.refused.map(({ family, codes }) => <li key={family.slug} data-codes={codes.join(" ")}><Link href={`/famille/${family.slug}`} className="underline">{family.name}</Link> : {codesMessage(codes)}</li>)}
          </ul>}
          {result.failed.length > 0 && <p data-code="NETWORK">{result.failed.length} non ajouté{result.failed.length > 1 ? "s" : ""} : {codeMessage("NETWORK")} Produits concernés : {result.failed.map((f, i) => <span key={f.slug}>{i > 0 && ", "}<Link href={`/famille/${f.slug}`} className="underline">{f.name}</Link></span>)}</p>}
          {result.setAside.length > 0 && <div data-testid="wishlist-set-aside">
            <p>{`${result.setAside.length} produit${result.setAside.length > 1 ? "s" : ""} laissé${result.setAside.length > 1 ? "s" : ""} de côté : ${result.setAside.length > 1 ? "ils" : "il"} ne se commande${result.setAside.length > 1 ? "nt" : ""} pas en ligne pour le moment ; demandez un devis depuis ${result.setAside.length > 1 ? "leur" : "sa"} fiche.`}</p>
            <ul className="mt-1 space-y-1">{result.setAside.map(({ family, state }) => <li key={family.slug} data-state={state}><Link href={`/famille/${family.slug}`} className="underline">{family.name}</Link> : {COMMERCIAL_STATE_LABEL[state]}</li>)}</ul>
          </div>}
          {result.choose.length > 0 && <div>
            <p>{result.choose.length} produit{result.choose.length > 1 ? "s demandent" : " demande"} de choisir une variante : ouvrez {result.choose.length > 1 ? "leur" : "sa"} fiche.</p>
            <ul className="mt-1 space-y-1">{result.choose.map((f) => <li key={f.slug}><Link href={`/famille/${f.slug}`} className="underline">{f.name}</Link></li>)}</ul>
          </div>}
        </>}
      </div>
      <Status state={state} empty={emptyBox(<><p className="font-medium text-ink">Votre sélection est vide.</p><p className="mt-1">Utilisez « Ma sélection » sur une fiche ou une carte pour garder un produit ici ; elle reste sur cet appareil.</p><Link href="/recherche" className="mt-3 inline-flex h-[44px] items-center rounded-[9px] bg-brand px-4 font-medium text-white hover:bg-brand-dark">Voir le catalogue</Link></>)} />
      {gone.length > 0 && (
        <p role="note" className="rounded-[9px] border border-line bg-surface px-3 py-2 text-sm text-ink-2">
          {gone.length} produit{gone.length > 1 ? "s" : ""} de votre sélection {gone.length > 1 ? "ne sont" : "n’est"} plus disponible{gone.length > 1 ? "s" : ""}.{" "}
          <button type="button" className="font-medium underline" onClick={() => gone.forEach((s) => removeFromList(KEYS.wishlist, s))}>Les retirer</button>
        </p>
      )}
      {state.status === "ready" && state.families.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-label="Ma sélection">
          {state.families.map((f) => (
            <li key={f.slug} className="flex flex-col overflow-hidden rounded-[14px] border border-line bg-white">
              <Link href={`/famille/${f.slug}`} className="group block">
                <MediaImage sha256={f.imageSha} alt="" width={320} className="h-[120px] w-full bg-white object-contain p-2 md:h-[150px]" />
                <span className="block p-3 text-sm">
                  {f.category && <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-ink-3">{f.category}</span>}
                  <span className="block font-semibold group-hover:underline">{f.name}</span>
                  {f.reference && <span className="mt-0.5 block font-mono text-xs text-ink-3">Réf : {shortRef(f.reference)}</span>}
                  <span className="mt-2 block text-sm text-ink-2">{f.priceText}</span>
                </span>
              </Link>
              <div className="mt-auto flex flex-wrap items-start gap-2 px-3 pb-3">
                <CompareButton slug={f.slug} name={f.name} variant="action" />
                <button type="button" onClick={() => removeFromList(KEYS.wishlist, f.slug)} className="inline-flex min-h-[44px] items-center px-1 text-xs font-medium text-ink-2 underline hover:text-ink">
                  Retirer<span className="sr-only"> {f.name} de ma sélection</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && <button type="button" onClick={() => clearList(KEYS.wishlist)} className="text-sm underline">Vider ma sélection</button>}
    </div>
  );
}

type SlotQuote = { key: string; quantity: number } & ({ state: "loading" } | { state: "failed" } | { state: "line"; line: PreviewLineJson });

/** Centimes exacts d'un montant C0 (« 198.00 ») : pour ranger des prix rendus par le serveur, jamais pour en calculer un. */
const cents = (amount: string): bigint | null => {
  const m = /^(\d+)\.(\d{2})$/.exec(amount);
  return m ? BigInt(m[1]!) * 100n + BigInt(m[2]!) : null;
};

/**
 * « Meilleur prix » (décision EC du 13/12) : seulement entre configurations chiffrées au MÊME conditionnement, même base fiscale et même devise, au moins deux ;
 * le plus bas prix unitaire rendu par le serveur (ex æquo tous marqués). Conditionnements différents : aucune marque, la page le dit (`mixed`).
 */
export function bestSlots(entries: readonly { id: string; pack: string | null; line: PreviewLineJson | null }[]): { best: Set<string>; mixed: boolean } {
  // L'unité (contrôle SOURCES Z) : pas d'axe de conditionnement, ou une valeur sans nombre (« à l'unité », « Unitaire » : la règle de rangement de l'axe, conditionnement.ts).
  const packGroup = (pack: string | null) => (pack === null || !/\d/.test(pack) ? "" : pack);
  const priced = entries.flatMap((e) => (e.line?.accepted && e.line.selection ? [{ id: e.id, group: `${packGroup(e.pack)}|${e.line.selection.tax_basis_or_status}|${e.line.selection.currency}`, cents: cents(e.line.selection.unit_amount) }] : []));
  if (priced.length < 2 || priced.some((p) => p.cents === null)) return { best: new Set(), mixed: false };
  if (new Set(priced.map((p) => p.group)).size > 1) return { best: new Set(), mixed: true };
  const lowest = priced.reduce((a, b) => (b.cents! < a ? b.cents! : a), priced[0]!.cents!);
  return { best: new Set(priced.filter((p) => p.cents === lowest).map((p) => p.id)), mixed: false };
}

/** Prix d'une colonne : celui du serveur pour SA référence à SA quantité ; sinon l'état (vérification, panne, sur devis, motif). */
function slotPrice(quote: SlotQuote | null): string {
  if (quote === null || quote.state === "loading") return "Vérification…";
  if (quote.state === "failed") return "Non vérifiable";
  const { line } = quote;
  if (line.accepted && line.selection) return price(line.selection.unit_amount, line.selection.tax_basis_or_status);
  return unpricedLabel(line.error_codes) ?? codesMessage(line.error_codes);
}

type ColumnProps = {
  slot: CompareSlot; family: FamilyItemsJson; config: CompareConfig; quote: SlotQuote | null; best: boolean; showDelay: boolean; showSummary: boolean; canCopy: boolean;
  /** Libellés des caractéristiques publiques de toutes les colonnes, dans l'ordre d'apparition : une ligne chacun, alignée, tiret si absente (B16). */
  specLabels: readonly string[];
  onConfig: (config: CompareConfig) => void; onCopy: () => void; onRemove: () => void; onRetry: () => void;
};

/** Une configuration comparée (V5 cxCompare) : photo, nom, référence exacte, modèle, quantité, prix du serveur, paliers, total, délai, actions. Lignes alignées par sous-grille. */
export function CompareColumn({ slot, family, config, quote, best, showDelay, showSummary, canCopy, specLabels, onConfig, onCopy, onRemove, onRetry }: ColumnProps) {
  const split = splitAccessories(family.schema, family.items);
  const typeLabel = split.schema.some((a) => a.axis === TYPE_AXIS) ? undefined : family.schema.find((a) => a.axis === TYPE_AXIS)?.label;
  const axesOf = (i: (typeof split.items)[number]) => (typeLabel === undefined ? i.axes : i.axes.filter((a) => a.label !== typeLabel));
  const item = split.items.find((i) => i.public_item_key === config.key) ?? split.items[0];
  if (!item) return null;
  const minimum = minimumQuantity(item.rows);
  const verdict = readQuantity(config.qty, minimum, MAX_QUANTITY);
  const quantity = verdict.ok ? verdict.quantity : null;
  const current = quote && quantity !== null && quote.key === item.public_item_key && quote.quantity === quantity ? quote : null;
  const line = current?.state === "line" ? current.line : null;
  const pack = lotValue(item.variant_axes);
  const isPack = pack !== null;
  const tiers = item.rows.filter((r) => r.selected && r.unit_amount);
  const id = slot.id.replace(/[^a-z0-9-]/g, "-");
  const setQty = (raw: string) => onConfig({ key: item.public_item_key, qty: raw });
  const cell = "min-w-0 border-x border-line bg-white px-4";
  return (
    <div className="grid grid-rows-subgrid [overflow-wrap:anywhere]" style={{ gridRow: `span ${8 + specLabels.length + (showDelay ? 1 : 0) + (showSummary ? 1 : 0)}` }} data-testid="compare-col" data-slot={slot.id}>
      {/* L3 (maquette V5, comparateur) : cadre gris clair de 268 px de haut au-dessus de 768 px (planche à 1:1, accord EC du 14/12), le visuel entier dedans ; le blanc de l'image se fond dans le gris. */}
      <div className={`${cell} border-t pt-4`}><div className="relative aspect-[1.7] w-full bg-surface-subtle md:aspect-auto md:h-[268px]" data-testid="compare-image"><MediaImage sha256={item.own_image_sha256 ?? family.image_sha256} alt="" width={640} className="absolute inset-[7%] h-[86%] w-[86%] bg-transparent! object-contain mix-blend-multiply" /></div></div>
      <div className={cell}>
        <h2 className="text-base font-semibold"><Link href={`/famille/${family.slug}?article=${item.public_item_key}`} className="hover:underline">{family.name}</Link></h2>
        <p className="text-xs text-ink-2">Réf. <span data-testid="compare-ref">{shortRef(item.public_item_key)}</span></p>
      </div>
      {/* Q18-025 : le résumé publié de la famille, tel quel ; une case vide garde les colonnes alignées. */}
      {showSummary && <div className={`${cell} text-sm text-ink-2`} data-testid="compare-summary">{family.summary ?? "—"}</div>}
      <div className={`${cell} space-y-1`}>
        <label htmlFor={`compare-ref-${id}`} className="block text-xs font-medium text-ink-2">Modèle / variante</label>
        {split.items.length > 1 ? (
          <select
            id={`compare-ref-${id}`}
            value={item.public_item_key}
            onChange={(e) => {
              const next = split.items.find((i) => i.public_item_key === e.target.value);
              if (!next) return;
              // Quantité gardée si elle vaut pour le nouveau modèle, sinon son minimum (02 UX-C13).
              const keep = readQuantity(config.qty, minimumQuantity(next.rows), MAX_QUANTITY).ok;
              onConfig({ key: next.public_item_key, qty: keep ? config.qty : String(minimumQuantity(next.rows)) });
            }}
            className="min-h-[44px] w-full rounded-[3px] border border-line-strong bg-white px-2 text-xs"
            data-testid="compare-model"
          >
            {split.items.map((i) => <option key={i.public_item_key} value={i.public_item_key}>{[axesText(axesOf(i)), shortRef(i.public_item_key)].filter(Boolean).join(" · ")}</option>)}
          </select>
        ) : (
          <p id={`compare-ref-${id}`} className="text-sm">{axesText(axesOf(item)) || "Modèle unique"}</p>
        )}
      </div>
      <div className={`${cell} space-y-1`}>
        <label htmlFor={`compare-q-${id}`} className="block text-xs font-medium text-ink-2">Quantité</label>
        <div className="flex">
          <button type="button" aria-label={`Diminuer la quantité de ${family.name}`} onClick={() => setQty(String(quantity === null ? minimum : Math.max(minimum, quantity - 1)))} className="h-[44px] w-[44px] rounded-l-[3px] border border-line-strong bg-white">−</button>
          <input
            id={`compare-q-${id}`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={config.qty}
            aria-invalid={!verdict.ok}
            aria-describedby={!verdict.ok ? `compare-q-${id}-err` : undefined}
            onChange={(e) => setQty(e.target.value)}
            className="tabular h-[44px] w-20 border-y border-line-strong bg-white px-2 text-center"
            data-testid="compare-qty"
          />
          <button type="button" aria-label={`Augmenter la quantité de ${family.name}`} onClick={() => setQty(String(quantity === null ? minimum : Math.min(MAX_QUANTITY, quantity + 1)))} className="h-[44px] w-[44px] rounded-r-[3px] border border-line-strong bg-white">+</button>
        </div>
        {!verdict.ok && <p id={`compare-q-${id}-err`} className="text-xs text-signal">{quantityMessage(verdict.reason, minimum)}</p>}
      </div>
      <div className={`${cell} space-y-1`} aria-live="polite">
        <span className="block text-xs text-ink-2">{isPack ? "Prix du conditionnement" : "Prix unitaire"}</span>
        <strong className="tabular block text-2xl font-semibold" data-testid="compare-price" data-codes={line && !line.accepted ? line.error_codes.join(" ") : undefined}>{quantity === null ? "—" : item.commercial_state ? COMMERCIAL_STATE_LABEL[item.commercial_state] : slotPrice(current)}</strong>
        {current?.state === "failed" && (
          <button type="button" onClick={onRetry} className="inline-flex min-h-[44px] items-center text-sm font-medium underline" data-testid="compare-retry">Réessayer</button>
        )}
        {isPack && <span className="block text-xs text-ink-2">{pack}</span>}
        {best && <span className="inline-block rounded-full bg-signal px-2 py-0.5 text-[11px] font-semibold text-white" data-testid="compare-best">Meilleur prix</span>}
      </div>
      <div className={cell} data-testid="compare-tiers">
        {tiers.length < 2 ? (
          <span className="text-xs text-ink-2">{tiers.length === 1 ? "Tarif unique" : "Aucun prix publié"}</span>
        ) : (
          <ul className="tabular text-xs">
            {tiers.map((r) => {
              const on = !!line?.selection && line.selection.rate_id === r.rate_id;
              return (
                <li key={r.tier_quantity} className={`flex justify-between gap-2 border-b border-line py-1 ${on ? "border-l-2 border-l-ink bg-[#eaeae8] pl-1 font-semibold" : ""}`} aria-current={on ? "true" : undefined}>
                  <span>{tierQuantity(r.quantity_min, r.quantity_max, pack)}</span>
                  <span>{money(r.unit_amount!)} {basisLabel(r.tax_basis_or_status)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className={`${cell} flex justify-between gap-2 text-sm`}>
        <span className="text-ink-2">Total ligne</span>
        <b className="tabular" data-testid="compare-total">{line?.accepted && line.selection && line.line_total ? price(line.line_total, line.selection.tax_basis_or_status) : "—"}</b>
      </div>
      {specLabels.map((label) => {
        const value = item.characteristics?.find((c) => c.label === label)?.value;
        return (
          <dl key={label} className={`${cell} flex justify-between gap-3 border-t border-t-line py-2 text-sm`} data-testid="compare-spec">
            <dt className="text-ink-2">{label}</dt>
            <dd className="text-right font-medium text-ink">{value ?? "—"}</dd>
          </dl>
        );
      })}
      {showDelay && (
        <dl className={`${cell} flex justify-between gap-2 text-xs`}>
          <dt className="text-ink-2">Délai</dt>
          <dd className="text-right" data-testid="compare-delay">{family.delivery_delay ?? "—"}</dd>
        </dl>
      )}
      <div className={`${cell} space-y-1 border-b pb-4`}>
        <Link href={`/famille/${family.slug}?article=${item.public_item_key}`} className="inline-flex min-h-[44px] items-center text-sm font-medium underline">Voir la fiche →</Link>
        {canCopy && split.items.length > 1 && (
          <div><button type="button" onClick={onCopy} className="inline-flex min-h-[44px] items-center text-sm font-medium underline" data-testid="compare-copy">Comparer une autre variante</button></div>
        )}
        <div><button type="button" onClick={onRemove} className="inline-flex min-h-[44px] items-center rounded-[3px] border border-line-strong bg-white px-2.5 text-xs font-medium hover:bg-surface" data-testid="compare-remove">Retirer<span className="sr-only"> {family.name}, réf. {shortRef(item.public_item_key)}, du comparateur</span></button></div>
      </div>
    </div>
  );
}

/**
 * Comparateur par configuration (V5, 02 UX-C13) : une colonne par emplacement (famille ou copie, 4 au plus), chacune avec SON modèle et SA quantité ; les articles
 * viennent de la lecture E7, chaque prix de l'aperçu serveur pour SA référence à SA quantité (réponse périmée ignorée). Changer une colonne laisse les autres intactes.
 */
export function CompareView() {
  const list = useLocalList(KEYS.compare);
  const slots = useCompareSlots();
  const configs = useCompareConfigs();
  const state = useFamilyItems(list);
  const families = state.status === "ready" ? state.families : [];
  const familyOf = (slug: string) => families.find((f) => f.slug === slug);
  // Configuration d'un emplacement : la sienne, sinon l'ouverture déterministe de la famille à son minimum.
  const configOf = (slot: CompareSlot): CompareConfig | null => {
    const own = configs[slot.id];
    if (own) return own;
    const f = familyOf(slot.slug);
    if (!f) return null;
    const main = splitAccessories(f.schema, f.items).items;
    const item = main.find((i) => i.public_item_key === f.opening_key) ?? main[0];
    return item ? { key: item.public_item_key, qty: String(minimumQuantity(item.rows)) } : null;
  };
  const shown = slots.flatMap((slot) => { const family = familyOf(slot.slug); const config = configOf(slot); return family && config ? [{ slot, family, config }] : []; });
  const [quotes, setQuotes] = useState<Record<string, SlotQuote>>({});
  // « Réessayer » d'une colonne (contrôle SOURCES AA) : sa réponse en échec est oubliée, l'effet la redemande.
  const [retries, setRetries] = useState(0);
  const retry = (id: string) => {
    setQuotes((all) => { const { [id]: _failed, ...rest } = all; return rest; });
    setRetries((n) => n + 1);
  };
  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;
  // Une demande par colonne valide (jamais une ligne commune : deux colonnes du même article seraient un doublon pour le serveur).
  const requests = shown.flatMap(({ slot, family, config }) => {
    const item = family.items.find((i) => i.public_item_key === config.key);
    const verdict = item ? readQuantity(config.qty, minimumQuantity(item.rows), MAX_QUANTITY) : null;
    return item && verdict?.ok ? [{ id: slot.id, key: item.public_item_key, variant_axes: item.variant_axes, quantity: verdict.quantity }] : [];
  });
  const requestKey = JSON.stringify(requests.map((r) => [r.id, r.key, r.quantity]));
  useEffect(() => {
    const todo = requests.filter((r) => { const q = quotesRef.current[r.id]; return !q || q.key !== r.key || q.quantity !== r.quantity || q.state === "loading"; });
    if (todo.length === 0) return;
    const ctrl = new AbortController();
    setQuotes((all) => ({ ...all, ...Object.fromEntries(todo.map((r) => [r.id, { state: "loading", key: r.key, quantity: r.quantity } as SlotQuote])) }));
    const timer = setTimeout(() => {
      for (const r of todo) {
        previewCart([{ public_item_key: r.key, variant_axes: r.variant_axes, quantity: r.quantity }], ctrl.signal)
          .then((res) => {
            if (ctrl.signal.aborted) return;
            const line = res.status === 200 ? res.json?.lines?.[0] : undefined;
            const answer: SlotQuote = line && line.public_item_key === r.key && line.quantity === r.quantity ? { state: "line", line, key: r.key, quantity: r.quantity } : { state: "failed", key: r.key, quantity: r.quantity };
            setQuotes((all) => ({ ...all, [r.id]: answer }));
          })
          .catch(() => { /* annulé : une nouvelle demande suit */ });
      }
    }, 300);
    return () => { clearTimeout(timer); ctrl.abort(); };
    // `requestKey` dit toutes les demandes (colonne, référence, quantité) : `requests` est recalculé à chaque rendu ; `retries` relance une colonne en échec.
  }, [requestKey, retries]);
  const lineOf = (id: string, config: CompareConfig, family: FamilyItemsJson): PreviewLineJson | null => {
    const q = quotes[id];
    const item = family.items.find((i) => i.public_item_key === config.key);
    const verdict = item ? readQuantity(config.qty, minimumQuantity(item.rows), MAX_QUANTITY) : null;
    return q?.state === "line" && verdict?.ok && q.key === config.key && q.quantity === verdict.quantity ? q.line : null;
  };
  const { best, mixed } = bestSlots(shown.map(({ slot, family, config }) => ({ id: slot.id, pack: packValue(family.items.find((i) => i.public_item_key === config.key)?.variant_axes), line: lineOf(slot.id, config, family) })));
  const showDelay = shown.some(({ family }) => family.delivery_delay !== null);
  const showSummary = shown.some(({ family }) => family.summary !== undefined);
  // B16 (décision de l'Owner du 13/12) : les caractéristiques publiques de l'article de chaque colonne, alignées par libellé.
  const specLabels = [...new Set(shown.flatMap(({ family, config }) => (family.items.find((i) => i.public_item_key === config.key)?.characteristics ?? []).map((c) => c.label)))];
  const canCopy = slots.length < LIMITS[KEYS.compare];
  return (
    <div className="min-w-0 space-y-4" data-testid="compare-view">
      <h1>Comparer les produits</h1>
      <p className="text-ink-2">Comparez les configurations et quantités réellement envisagées.</p>
      {list.length === 0 ? (
        emptyBox(<><p className="font-medium text-ink">Aucun produit à comparer. Utilisez « Comparer » sur une carte ou une fiche.</p><Link href="/recherche" className="mt-3 inline-flex h-[44px] items-center rounded-[3px] bg-brand px-4 font-medium text-white hover:bg-brand-dark">Voir le catalogue</Link></>)
      ) : (
        <>
          <Status state={state} empty={null} />
          {shown.length > 0 && (
            // P1 (13/12, 390 px) : seul le tableau défile, dans son cadre ; la page jamais. `relative` : les éléments absolus des colonnes (texte masqué de « Retirer »)
            // ont leur bloc de référence dans le cadre, qui les découpe ; `contain: inline-size` : le cadre ne transmet pas la largeur de son contenu à ses ancêtres.
            <div className="relative min-w-0 max-w-full overflow-x-auto pb-2 [contain:inline-size]" data-testid="compare-scroll">
              <div className="grid gap-x-4" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(250px, 1fr))` }} data-testid="compare-grid">
                {shown.map(({ slot, family, config }) => (
                  <CompareColumn
                    key={slot.id}
                    slot={slot}
                    family={family}
                    config={config}
                    quote={quotes[slot.id] ?? null}
                    best={best.has(slot.id)}
                    showDelay={showDelay}
                    showSummary={showSummary}
                    canCopy={canCopy}
                    specLabels={specLabels}
                    onConfig={(next) => setCompareConfig(slot.id, next)}
                    onCopy={() => copyCompareSlot(slot.slug, config)}
                    onRemove={() => removeCompareSlot(slot.id)}
                    onRetry={() => retry(slot.id)}
                  />
                ))}
              </div>
            </div>
          )}
          {shown.length === 1 && <p className="text-sm text-ink-2">Ajoutez un autre produit, ou comparez une autre variante de celui-ci.</p>}
          {mixed && <p role="note" className="text-sm text-ink-2" data-testid="compare-mixed">Pas de « meilleur prix » : les conditionnements comparés sont différents.</p>}
          {state.status === "ready" && state.missing.length > 0 && (
            <p role="note" className="text-sm text-ink-2">{state.missing.length} produit{state.missing.length > 1 ? "s" : ""} {state.missing.length > 1 ? "ne sont" : "n’est"} plus disponible{state.missing.length > 1 ? "s" : ""}.{" "}
              <button type="button" className="underline" onClick={() => state.missing.forEach((s) => removeFromList(KEYS.compare, s))}>Les retirer</button></p>
          )}
        </>
      )}
    </div>
  );
}

/** « Récemment consultés » d'une fiche : mémorise la famille vue ; montre jusqu'à 8 AUTRES familles vues si au moins 2 le sont. */
export function RecentlyViewed({ slug }: { slug: string }) {
  const list = useLocalList(KEYS.recent);
  useEffect(() => rememberRecent(slug), [slug]);
  const others = list.filter((s) => s !== slug).slice(0, 8);
  const state = useFamilies(others.length >= 2 ? others : []);
  if (others.length < 2 || state.status !== "ready" || state.families.length < 2) return null;
  return (
    <section aria-labelledby="recent-h" className="mt-10" data-testid="recently-viewed">
      <h2 id="recent-h" className="mb-6 text-xl font-semibold sm:text-2xl">Récemment consultés</h2>
      <CarouselRow label="Récemment consultés">
        {state.families.map((f) => (
          <li key={f.slug} className="shrink-0 snap-start">
            <Link href={`/famille/${f.slug}`} className="block overflow-hidden rounded-[14px] border border-line bg-white hover:border-ink-3">
              <MediaImage sha256={f.imageSha} alt="" width={320} className="aspect-square w-full" />
              <span className="block p-3"><span className="block text-sm font-semibold">{f.name}</span><span className="mt-1 block text-xs text-ink-2">{f.priceText}</span></span>
            </Link>
          </li>
        ))}
      </CarouselRow>
    </section>
  );
}
