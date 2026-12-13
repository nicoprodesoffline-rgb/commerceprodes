"use client";

/**
 * Bloc d'achat de la fiche Famille : variante → référence `PI-…` → paliers publiés → quantité → « Ajouter au panier »
 * (UNE action principale, UX-P10). Le prix pour la quantité saisie est demandé au SERVEUR (aperçu C0 `selectPrice`,
 * à l'instant serveur) ; le navigateur ne calcule ni ne choisit aucun prix.
 * Famille mixte (décision de l'Owner, DA5 à DA7 du 03/12) : les sélecteurs ne portent que le produit, les accessoires se cochent dessous, le total détaille chaque
 * ligne et UN seul bouton ajoute toutes les lignes ; « Commander seulement les accessoires » met la quantité du produit à 0. Ajout du produit seul : le panier qui
 * s'ouvre rappelle les accessoires (DA6).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cloneElement, isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { MAX_QUANTITY, useCart, type CartRecall, type DraftLine } from "@/components/cart/cart-provider";
import { totalWithBasis } from "@/components/cart/cart-summary";
import { quoteAllowed } from "@/components/cart/use-cart-preview";
import { startQuote } from "@/components/checkout/quote-draft";
import { AccessoryPicker, firstTierPrice, type AccessoryQuote } from "@/components/product/accessory-picker";
import { minimumQuantity, quantityMessage, readQuantity } from "@/components/product/minimum-quantity";
import { isUnpricedOnly } from "@/lib/site-catalog/quote-only";
import { openingKey, packValue } from "@/lib/site-catalog/conditionnement";
import { ACCESSORY_AXIS, TYPE_AXIS, isShown, splitAccessories } from "@/lib/site-catalog/variant-choice";
import { shortRef } from "@/lib/site-catalog/short-ref";
import { PriceGrid, type PriceGridRow } from "@/components/product/price-grid";
import { VariantSelector, type SelectorAxis } from "@/components/product/variant-selector";
import { previewCart } from "@/components/site/api";
import { useOpeningMetrics } from "@/components/site/use-opening-metrics";
import { codeMessage, codesMessage, reportCodes } from "@/components/site/codes";
import { ACCESSORY_OF, axesText, axisValue, basisLabel, money, price, type AxisDisplay } from "@/components/site/format";
import type { PreviewJson, PreviewLineJson } from "@/lib/site-business/client-types";

export type BuyBoxItem = {
  public_item_key: string;
  variant_axes: Record<string, string>;
  axes: AxisDisplay[];
  image_sha256: string | null;
  /** L'image propre de la variante (3.6), absente quand elle n'a que celle de la famille : la galerie l'affiche au choix de la variante. */
  own_image_sha256?: string | null;
  /** La « Pastille » de la variante, sinon de la famille : dessine la pastille du coloris. */
  pastille?: string | undefined;
  /** La « Teinte » fine posée au même endroit que la Pastille. */
  teinte?: string | undefined;
  /** Le « Reflet » (brillant / mat) posé au même endroit que la Pastille. */
  reflet?: string | undefined;
  rows: PriceGridRow[];
};

// Chaque réponse porte la demande (variante, quantité) à laquelle elle répond : un prix n'est affiché que pour la
// demande COURANTE (revue I1 D-03 : entre une saisie et la réponse, la nouvelle quantité s'affichait avec le prix et le
// total de l'ancienne, dans une région `aria-live`). Toute autre réponse est obsolète et ignorée.
type QuoteFor = { key: string; quantity: number };
type Quote =
  | { state: "idle" }
  | ({ state: "loading" } & QuoteFor)
  | ({ state: "line"; line: PreviewLineJson; sequence: number } & QuoteFor)
  | ({ state: "error"; text: string; codes: string[] } & QuoteFor);

type Feedback = { kind: "ok"; text: string } | { kind: "error"; text: string; codes: string[] } | null;

/** Une ligne que le bouton ajoutera, à une quantité valide : ce que reçoit le panier et ce que le total écrit (« 50 × Chaise · Gris »). */
type Wanted = { draft: DraftLine; text: string };

/** Le nom d'un accessoire : sa valeur sur l'axe « accessoire », sinon ses autres valeurs montrées, après « Accessoire ». */
function accessoryName(i: BuyBoxItem): string {
  const own = i.variant_axes[ACCESSORY_AXIS];
  if (isShown(own)) return axisValue(own);
  const rest = Object.entries(i.variant_axes).filter(([k, v]) => k !== TYPE_AXIS && isShown(v)).map(([, v]) => axisValue(v));
  return ["Accessoire", ...rest].join(" · ");
}


export function FamilyBuyBox({
  familyName,
  familySlug,
  description,
  schema,
  items,
  initialKey,
  gallery,
  notice,
  children,
  className = "",
}: {
  familyName: string;
  familySlug: string;
  description?: string;
  schema: SelectorAxis[];
  items: BuyBoxItem[];
  initialKey?: string | undefined;
  gallery?: ReactNode;
  notice?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const { add, lines } = useCart();
  const router = useRouter();
  const split = splitAccessories(schema, items);
  const hasAccessories = split.accessories.length > 0;
  // « Type » n'est plus un sélecteur quand les accessoires sont à part : « Type : Produit » n'est plus écrit (fiche, total, panier).
  const typeLabel = split.schema.some((a) => a.axis === TYPE_AXIS) ? undefined : schema.find((a) => a.axis === TYPE_AXIS)?.label;
  const axesOf = (i: BuyBoxItem): AxisDisplay[] => (typeLabel === undefined ? i.axes : i.axes.filter((a) => a.label !== typeLabel));
  // `?article=` d'un accessoire : la fiche s'ouvre sur le produit, l'accessoire déjà coché.
  const initialAccessory = split.accessories.find((a) => a.public_item_key === initialKey);
  const [selectedKey, setSelectedKey] = useState(
    (initialAccessory ? openingKey(split.items, split.schema, undefined) : initialKey) ?? split.items[0]?.public_item_key ?? "",
  );
  useOpeningMetrics("views", [selectedKey]);
  const [qtyRaw, setQtyRaw] = useState(() => String(minimumQuantity(items.find((i) => i.public_item_key === selectedKey)?.rows ?? [])));
  const [quote, setQuote] = useState<Quote>({ state: "idle" });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  // États ajoutés par DA5, déclarés APRÈS ceux d'avant : leur ordre d'appel ne change pas.
  const [picked, setPicked] = useState<Record<string, string>>(() => (initialAccessory ? { [initialAccessory.public_item_key]: String(minimumQuantity(initialAccessory.rows)) } : {}));
  const qtyId = useRef(`qty-${familySlug}`).current;
  const item = items.find((i) => i.public_item_key === selectedKey);
  const minimum = minimumQuantity(item?.rows ?? []);
  // DA7 : « Commander seulement les accessoires » met la quantité du produit à 0 (famille avec accessoires seulement).
  const productOff = hasAccessories && qtyRaw === "0";
  // UNE lecture des quantités (produit et accessoires, relecture PARCOURS) : un verdict refusé affiche « entière » ou « minimum » près du champ et bloque tout envoi.
  const verdict = productOff ? null : readQuantity(qtyRaw, minimum, MAX_QUANTITY);
  const quantity = productOff ? 0 : verdict?.ok ? verdict.quantity : null;
  const belowMinimum = verdict?.ok === false && verdict.reason === "minimum";
  const minimumOf = (key: string) => minimumQuantity(split.accessories.find((a) => a.public_item_key === key)?.rows ?? []);
  const accessoryQuantity = (a: BuyBoxItem): number | null => { const v = readQuantity(picked[a.public_item_key]!, minimumQuantity(a.rows), MAX_QUANTITY); return v.ok ? v.quantity : null; };

  // Les lignes que le bouton ajoutera : le produit (quantité > 0), puis chaque accessoire coché, dans l'ordre du bloc.
  const pickedRows = split.accessories.filter((a) => picked[a.public_item_key] !== undefined);
  // Un accessoire coché à une quantité refusée (« entière » ou « minimum ») n'est pas ajoutable : la ligne le dit, le bouton est grisé.
  const accessoriesValid = pickedRows.every((a) => accessoryQuantity(a) !== null);
  // Quantité du produit refusée : ni panier ni devis, avec ou sans accessoires (02 §9.2), et aucun total (relecture PARCOURS P2-1) ; jamais « Sur devis ».
  const productBlocked = verdict?.ok === false;
  // Les lignes voulues, toutes à une quantité valide : un accessoire refusé n'empêche pas de chiffrer les autres (02 UX-C10), le total et l'ajout restent bloqués.
  const wanted: Wanted[] = [];
  if (item && quantity !== null && quantity > 0) {
    const values = axesOf(item).map((a) => axisValue(a.value));
    wanted.push({
      draft: { public_item_key: item.public_item_key, variant_axes: item.variant_axes, quantity, family_name: familyName, family_slug: familySlug, axes: axesOf(item) },
      text: `${quantity} × ${[familyName, ...values].join(" · ")}`,
    });
  }
  for (const a of pickedRows) {
    const q = accessoryQuantity(a);
    if (q === null) continue;
    const name = accessoryName(a);
    wanted.push({
      draft: { public_item_key: a.public_item_key, variant_axes: a.variant_axes, quantity: q, family_name: name, family_slug: familySlug, axes: [{ label: ACCESSORY_OF, value: familyName }] },
      text: `${q} × ${name}`,
    });
  }
  const addable = wanted.length > 0 && accessoriesValid && !productBlocked;
  const wantedKey = JSON.stringify(wanted.map((w) => [w.draft.public_item_key, w.draft.quantity]));
  const [combo, setCombo] = useState<{ key: string; json: PreviewJson | null } | null>(null);
  // Relecture PARCOURS (02 UX-C10) : la quantité du produit avant « Commander seulement les accessoires », rendue au retour si elle est encore valide.
  const [savedQty, setSavedQty] = useState<string | null>(null);
  const [qtyNote, setQtyNote] = useState<string | null>(null);

  function setQuantity(raw: string) {
    setQtyNote(null);
    setQtyRaw(raw);
  }

  function toggleAccessoriesOnly() {
    if (!productOff) {
      setSavedQty(qtyRaw);
      setQuantity("0");
      return;
    }
    const back = savedQty !== null && readQuantity(savedQty, minimum, MAX_QUANTITY).ok ? savedQty : null;
    setQuantity(back ?? String(minimum));
    if (back === null && savedQty !== null) setQtyNote(`Quantité remise au minimum de commande : ${minimum}.`);
  }

  // 02 §9.2 (relecture PARCOURS) : la quantité saisie est gardée si elle vaut pour le nouveau modèle ; un entier sous son minimum remonte au minimum, et la phrase
  // le dit ; une saisie non entière n'est jamais réécrite (elle reste signalée). « Accessoires seuls » : rien ne change.
  function selectVariant(key: string) {
    setSelectedKey(key);
    const nextMinimum = minimumQuantity(items.find((i) => i.public_item_key === key)?.rows ?? []);
    const next = readQuantity(qtyRaw, nextMinimum, MAX_QUANTITY);
    if (!productOff && !next.ok && next.reason === "minimum") {
      setQtyRaw(String(nextMinimum));
      setQtyNote(`Quantité remise au minimum de commande : ${nextMinimum}.`);
    } else setQtyNote(null);
    setFeedback(null);
  }

  // Adresse partageable de la variante choisie (sans rechargement).
  useEffect(() => {
    if (!item) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("article") !== item.public_item_key) {
      url.searchParams.set("article", item.public_item_key);
      window.history.replaceState(window.history.state, "", url.pathname + url.search);
    }
  }, [item]);

  // Prix pour la quantité saisie : aperçu serveur, différé de 300 ms, annulé si la saisie change.
  useEffect(() => {
    if (!item || quantity === null || quantity === 0) {
      setQuote({ state: "idle" });
      return;
    }
    const ctrl = new AbortController();
    const asked: QuoteFor = { key: item.public_item_key, quantity };
    // Dès la saisie (avant le délai de 300 ms) : « vérification… », jamais le prix d'une demande précédente.
    setQuote({ state: "loading", ...asked });
    const timer = setTimeout(async () => {
      try {
        const r = await previewCart([{ public_item_key: item.public_item_key, variant_axes: item.variant_axes, quantity }], ctrl.signal);
        if (ctrl.signal.aborted) return; // demande remplacée entre-temps : réponse obsolète
        const line = r.json?.lines?.[0];
        if (r.status === 200 && line && r.json) setQuote({ state: "line", line, sequence: r.json.catalogue_sequence, ...asked });
        else if (r.network) setQuote({ state: "error", text: codeMessage("NETWORK"), codes: ["NETWORK"], ...asked });
        else {
          const codes = r.json?.error_codes?.length ? r.json.error_codes : [r.json?.site_status ?? "TRANSPORT_ERROR"];
          setQuote({ state: "error", text: codesMessage(codes), codes, ...asked });
        }
      } catch {
        /* annulé */
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [item, quantity]);

  // DA5 : le total détaillé (produit et accessoires cochés) est un aperçu serveur des lignes valides, différé de 300 ms ; seule la réponse à la demande courante compte.
  useEffect(() => {
    if (!hasAccessories || wanted.length === 0) {
      setCombo(null);
      return;
    }
    const ctrl = new AbortController();
    const asked = wantedKey;
    const request = wanted.map((w) => ({ public_item_key: w.draft.public_item_key, variant_axes: w.draft.variant_axes, quantity: w.draft.quantity }));
    setCombo(null);
    const timer = setTimeout(async () => {
      try {
        const r = await previewCart(request, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setCombo({ key: asked, json: r.status === 200 && r.json ? r.json : null });
      } catch {
        /* annulé */
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
    // `wantedKey` dit toute la demande (Items et quantités) : `wanted` est recalculé à chaque rendu.
  }, [wantedKey, hasAccessories]);
  const comboNow = combo && combo.key === wantedKey ? combo : null;
  /** La ligne de l'aperçu combiné pour cet Item, si elle répond à sa quantité courante. */
  const comboLine = (key: string): PreviewLineJson | null => {
    const n = wanted.findIndex((w) => w.draft.public_item_key === key);
    const l = n === -1 ? undefined : comboNow?.json?.lines?.[n];
    return l && l.public_item_key === key && l.quantity === wanted[n]!.draft.quantity ? l : null;
  };
  /** L'état d'un accessoire coché pour le bloc : en attente tant que l'aperçu courant n'est pas revenu, en panne s'il a échoué ou ne porte pas la ligne. */
  const accessoryQuote = (key: string): AccessoryQuote => {
    if (comboNow === null) return { state: "pending" };
    const line = comboLine(key);
    return line ? { state: "line", line } : { state: "failed" };
  };
  // Montants du total détaillé (UX Forge, R2 : jamais « — », un montant absent est laissé vide). Aperçu en échec (réseau, 503) : aucun montant, une phrase le dit.
  const blocked = !accessoriesValid || productBlocked;
  const comboFailed = comboNow !== null && comboNow.json === null;
  const lineAmount = (n: number): string => {
    if (blocked || comboFailed) return "";
    const l = comboLine(wanted[n]!.draft.public_item_key);
    if (comboNow === null || !l) return "…";
    if (l.accepted && l.selection && l.line_total) return price(l.line_total, l.selection.tax_basis_or_status);
    return isUnpricedOnly(l.error_codes) ? "Sur devis" : codesMessage(l.error_codes);
  };
  const totalText = (() => {
    if (wanted.length === 0 || blocked || comboFailed) return "";
    if (comboNow === null) return "…";
    const json = comboNow.json!;
    if (json.accepted && json.total_amount) return totalWithBasis(json);
    return wanted.every((w) => { const l = comboLine(w.draft.public_item_key); return !!l && ((l.accepted && !!l.selection) || isUnpricedOnly(l.error_codes)); }) ? "Selon devis" : "";
  })();

  // Réponse de la demande courante seulement (variante ET quantité, côté demande et côté ligne renvoyée).
  const current =
    quote.state !== "idle" && quantity !== null && quote.key === item?.public_item_key && quote.quantity === quantity
      ? quote.state !== "line" || (quote.line.public_item_key === item?.public_item_key && quote.line.quantity === quantity)
        ? quote
        : null
      : null;
  const priced = current?.state === "line" && current.line.accepted && current.line.selection ? current.line : null;
  useEffect(() => {
    if (belowMinimum || quantity === null) return;
    if (current?.state === "error") reportCodes("family-price", current.codes);
    else if (current?.state === "line" && !priced?.selection) reportCodes("family-price", current.line.error_codes);
  }, [current, priced, belowMinimum, quantity]);
  useEffect(() => {
    if (feedback?.kind === "error") reportCodes("family-add", feedback.codes);
  }, [feedback]);

  if (!item) return <p>Ce produit est momentanément indisponible.</p>;
  // Item d'un conditionnement (lot, X+Y) : son prix est celui de l'article entier, jamais un prix à l'unité (le montant C0 s'appelle `unit_amount` : on n'écrit pas « l'unité »).
  const pack = packValue(item.variant_axes);
  const inCart = lines.find((l) => l.public_item_key === item.public_item_key);
  // « Prix sur devis » (fenêtre `rq-`) : aucun montant, pas d'« Ajouter au panier » ; la demande de devis part directement de la fiche.
  const quoteOnly =
    ((item.rows ?? []).length > 0 && (item.rows ?? []).every((r) => !r.selected && r.error_codes?.length === 1 && r.error_codes[0] === "QUOTE_ONLY")) ||
    (current?.state === "line" && current.line.error_codes?.length === 1 && current.line.error_codes[0] === "QUOTE_ONLY");
  // Le produit sur devis ne s'achète pas : quand il est dans la configuration, le devis est l'action principale. En « accessoires seuls », il n'y est plus : les
  // accessoires chiffrés restent achetables (02 UX-C10, V5).
  const quoteFirst = quoteOnly && !productOff;

  /**
   * Ajoute au panier toutes les lignes voulues (le produit, puis les accessoires cochés) en UN geste, après un aperçu serveur de toutes : si une seule est
   * refusée, rien n'est ajouté. `toQuote` (03 UX-C16) : ces mêmes lignes REMPLACENT le brouillon de devis (TRANSACTION), le panier n'est ni lu ni modifié,
   * puis /devis ; seulement si l'aperçu permet un devis, sinon rien n'est envoyé et la fiche le dit.
   */
  async function onAdd(toQuote = false) {
    if (!item || !addable) return;
    const asked = wanted;
    // Le bouton qui a lancé l'ajout : le tiroir lui rend le focus à sa fermeture (il est désactivé pendant la vérification, donc le lire plus tard ne donnerait rien).
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setBusy(true);
    setFeedback(null);
    try {
      const r = await previewCart(asked.map((w) => ({ public_item_key: w.draft.public_item_key, variant_axes: w.draft.variant_axes, quantity: w.draft.quantity })));
      if (toQuote) {
        const nothing = "Rien n'a été envoyé au devis.";
        if (r.network) setFeedback({ kind: "error", text: `${codeMessage("NETWORK")} ${nothing}`, codes: ["NETWORK"] });
        else if (r.status === 200 && r.json && r.json.lines?.length === asked.length && quoteAllowed(r.json)) {
          if (startQuote(asked.map((w) => w.draft), r.json.catalogue_sequence)) { router.push("/devis"); return; }
          setFeedback({ kind: "error", text: nothing, codes: [] });
        } else {
          const refused = r.json?.lines?.find((l) => !l.accepted && !isUnpricedOnly(l.error_codes));
          const codes = refused?.error_codes?.length ? refused.error_codes : r.json?.error_codes?.length ? r.json.error_codes : [r.json?.site_status ?? "TRANSPORT_ERROR"];
          setFeedback({ kind: "error", text: `${nothing} ${codesMessage(codes)}`, codes });
        }
        return;
      }
      const got = asked.map((_, n) => r.json?.lines?.[n]);
      const priced = (l: PreviewLineJson | undefined) => !!(l?.accepted && l.selection);
      const unpriced = (l: PreviewLineJson | undefined) => !!l && !priced(l) && isUnpricedOnly(l.error_codes);
      if (r.network) setFeedback({ kind: "error", text: `${codeMessage("NETWORK")} Rien n'a été ajouté.`, codes: ["NETWORK"] });
      else if (r.status === 200 && r.json && got.every((l) => priced(l) || unpriced(l))) {
        const sequence = r.json.catalogue_sequence;
        // DA6 : le produit ajouté seul, quand la famille a des accessoires : le panier qui s'ouvre les rappelle.
        const product = got[0];
        const recall: CartRecall | undefined = hasAccessories && asked.length === 1 && asked[0]!.draft.public_item_key === item.public_item_key ? {
          added: { text: asked[0]!.text, amount: product?.line_total && product.selection ? price(product.line_total, product.selection.tax_basis_or_status) : null, image_sha256: item.image_sha256 },
          suggestions: split.accessories.filter((a) => !lines.some((l) => l.public_item_key === a.public_item_key)).slice(0, 3).map((a) => {
            const name = accessoryName(a);
            // « Sur devis » seulement quand la ligne du minimum a pour seul code QUOTE_ONLY ; sans prix autrement, le tiroir dit « Prix non disponible ».
            const atMinimum = a.rows.find((r) => r.tier_quantity === minimumQuantity(a.rows));
            const quoteOnly = !!atMinimum && !atMinimum.selected && atMinimum.error_codes.length === 1 && atMinimum.error_codes[0] === "QUOTE_ONLY";
            return { name, image_sha256: a.image_sha256, price: firstTierPrice(a.rows), ...(quoteOnly ? { quoteOnly: true } : {}), draft: { public_item_key: a.public_item_key, variant_axes: a.variant_axes, quantity: minimumQuantity(a.rows), family_name: name, family_slug: familySlug, axes: [{ label: ACCESSORY_OF, value: familyName }] } };
          }),
        } : undefined;
        // Tous les accessoires déjà au panier : rien à rappeler, le tiroir ordinaire s'ouvre.
        const withRecall = recall && recall.suggestions.length > 0 ? { recall } : {};
        asked.forEach((w, n) => add(w.draft, sequence, n === asked.length - 1 ? { announce: true, opener, ...withRecall } : { announce: false }));
        if (asked.length > 1) {
          setFeedback({ kind: "ok", text: `Ajouté au panier — ${asked.map((w) => w.text).join(", ")}.${got.some(unpriced) ? " Seule une demande de devis sera possible pour les lignes sans prix." : ""}` });
        } else {
          const l = got[0]!;
          const q = asked[0]!.draft.quantity;
          const shown = asked[0]!.draft.public_item_key === item.public_item_key ? axesText(axesOf(item)) : asked[0]!.text.replace(/^\d+ × /, "");
          setFeedback(priced(l)
            ? { kind: "ok", text: `Ajouté au panier — ${q} × ${shown}, ${unit(l.selection!.unit_amount, l.selection!.tax_basis_or_status)}${pack && asked[0]!.draft.public_item_key === item.public_item_key ? " chacun" : " l'unité"}.` }
            : { kind: "ok", text: `Ajouté au panier sans prix — ${q} × ${shown}. Seule une demande de devis sera possible pour cette ligne.` });
        }
      } else {
        const refused = got.find((l) => l && !priced(l) && !unpriced(l));
        const codes = refused?.error_codes?.length ? refused.error_codes : r.json?.error_codes?.length ? r.json.error_codes : [r.json?.site_status ?? "TRANSPORT_ERROR"];
        setFeedback({ kind: "error", text: `Rien n'a été ajouté. ${codesMessage(codes)}`, codes });
      }
    } finally {
      setBusy(false);
    }
  }

  const unit = price;
  const count = wanted.length;
  // Famille avec accessoires (DA5) : le bouton dit le nombre de lignes ; sur téléphone, il est dans une barre du bas avec le total.
  const addLabel = busy ? "Vérification…" : hasAccessories
    ? <><span className="lg:hidden">Ajouter au panier ({count})</span><span className="hidden lg:inline">Ajouter au panier · {count} article{count > 1 ? "s" : ""}</span></>
    : "Ajouter au panier";
  const addButton = (
    <button
      type="button"
      onClick={() => onAdd()}
      disabled={busy || !addable}
      className={hasAccessories
        ? "product-add-to-cart min-h-[48px] flex-1 rounded-[3px] bg-[color:var(--color-brand,#a71c19)] px-5 py-3 font-semibold text-white hover:bg-[color:var(--color-brand-dark,#8f1815)] disabled:cursor-not-allowed disabled:opacity-50 lg:flex-none"
        : "product-add-to-cart fixed inset-x-4 bottom-[72px] z-30 min-h-[48px] rounded-[3px] bg-[color:var(--color-brand,#a71c19)] md:bottom-4 lg:static lg:z-auto lg:flex-1 px-5 py-3 font-semibold text-white hover:bg-[color:var(--color-brand-dark,#8f1815)] disabled:cursor-not-allowed disabled:opacity-50"}
    >
      {addLabel}
    </button>
  );
  const addButtons = (
    <>
            {!quoteFirst && (hasAccessories ? (
            <div className="fixed inset-x-4 bottom-[72px] z-30 flex items-center gap-3 rounded-[3px] border border-line bg-white p-2 shadow-lg md:bottom-4 lg:static lg:z-auto lg:contents" data-testid="add-bar">
              <p className="tabular text-sm lg:hidden"><span className="text-ink-2">Total</span> <strong>{totalText}</strong></p>
              {addButton}
            </div>
            ) : addButton)}
            <button
              type="button"
              onClick={() => onAdd(true)}
              disabled={busy || !addable}
              className={quoteFirst
                ? "min-h-[48px] w-full rounded-[3px] bg-[color:var(--color-brand,#a71c19)] px-5 py-3 font-semibold text-white hover:bg-[color:var(--color-brand-dark,#8f1815)] disabled:cursor-not-allowed disabled:opacity-50 lg:flex-1"
                : `min-h-[48px] w-full rounded-[3px] border border-[color:var(--color-brand,#a71c19)] bg-white px-5 py-3 font-semibold text-[color:var(--color-brand,#a71c19)] hover:bg-[color:var(--color-brand-subtle,#f6e9e8)] disabled:cursor-not-allowed disabled:opacity-50${hasAccessories ? " lg:w-auto" : ""}`}
              data-testid="quote-from-family"
            >
              Demander un devis
            </button>
    </>
  );

  return (
    <section aria-labelledby="buy-h" className={`grid min-w-0 grid-cols-1 items-start gap-6 lg:gap-10 [overflow-wrap:anywhere] ${className}`}>
      {/* Sur mobile, l'en-tête et les contrôles entourent la galerie ; sur ordinateur, ils forment le panneau de droite. */}
      <div className="contents lg:order-2 lg:block lg:min-w-0 lg:space-y-6 lg:border lg:border-line lg:bg-white lg:p-7">
        <div className="order-1 min-w-0 space-y-4" data-testid="product-heading">
          {notice}
          <h1 id="buy-h" className="scroll-mt-40 text-2xl font-semibold leading-tight text-ink sm:text-3xl">{familyName}</h1>
          <div className="text-sm text-ink-2" data-testid="selected-variant">
            <p>Référence <span className="font-medium text-ink" data-testid="item-ref" data-key={item.public_item_key}>{shortRef(item.public_item_key)}</span></p>
            {axesOf(item).length > 0 && <p className="mt-1">{axesText(axesOf(item))}</p>}
          </div>
          {quoteOnly && <p className="text-2xl font-semibold text-[color:var(--color-brand,#a71c19)]" data-testid="product-price-quote">Prix sur devis</p>}
          {priced?.selection && (
            <p className="tabular text-3xl font-semibold text-[color:var(--color-brand,#a71c19)]" data-testid="product-price">
              {price(priced.selection.unit_amount, priced.selection.tax_basis_or_status)}
              <span className="mt-1 block text-sm font-normal text-ink-2" data-testid="price-unit-note">{pack ?? "l’unité"}</span>
            </p>
          )}
        </div>
        <div className="order-3 min-w-0 space-y-6" data-testid="product-controls">
          <VariantSelector options={split.schema} items={split.items} selectedKey={selectedKey} onSelect={selectVariant} />

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor={qtyId} className="mb-1 block text-sm font-medium">Quantité</label>
              <div className="flex">
                <button type="button" aria-label="Diminuer la quantité" onClick={() => setQuantity(String(productOff ? 0 : quantity === null ? minimum : Math.max(minimum, quantity - 1)))} className="h-[44px] w-[44px] rounded-l-[9px] border border-line-strong bg-white text-lg">−</button>
                <input
                  id={qtyId}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={qtyRaw}
                  aria-invalid={productBlocked}
                  aria-describedby={`${qtyId}-help${minimum > 1 ? ` ${qtyId}-minimum` : ""}`}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="tabular h-[44px] w-20 border-y border-line-strong bg-white px-2 text-center"
                />
                <button type="button" aria-label="Augmenter la quantité" onClick={() => setQuantity(String(productOff || quantity === null ? minimum : Math.min(MAX_QUANTITY, quantity + 1)))} className="h-[44px] w-[44px] rounded-r-[9px] border border-line-strong bg-white text-lg">+</button>
              </div>
              {minimum > 1 && <p id={`${qtyId}-minimum`} className="mt-1 text-sm text-ink-2">Quantité minimale : {minimum}</p>}
              {qtyNote && <p role="status" className="mt-1 text-sm text-ink-2" data-testid="qty-note">{qtyNote}</p>}
            </div>
            {!hasAccessories && addButtons}
          </div>
          <p
            id={`${qtyId}-help`}
            className="-mt-2 text-sm"
            aria-live="polite"
            aria-busy={!belowMinimum && quantity !== null && quantity > 0 && (current === null || current.state === "loading")}
            data-testid="qty-price"
            data-quote-state={productOff ? "off" : quantity === null ? "invalid" : current === null ? "loading" : current.state}
            data-quote-quantity={current && current.state !== "loading" ? current.quantity : undefined}
          >
            {productOff ? null : verdict?.ok === false ? (
              <span className="text-signal">{quantityMessage(verdict.reason, minimum)}</span>
            ) : quantity === null ? null : current === null || current.state === "loading" ? (
              <span className="text-ink-3">Prix pour {quantity} : vérification…</span>
            ) : current.state === "error" ? (
              <span className="text-signal" data-codes={current.codes.join(" ")}>{current.text}</span>
            ) : priced?.selection ? (
              <span>
                Pour {pack ? <>{quantity} × {pack}</> : quantity} : <strong>{unit(priced.selection.unit_amount, priced.selection.tax_basis_or_status)}</strong> {pack ? "chacun" : <>l&apos;unité</>}
                {priced.line_total ? <>, soit {money(priced.line_total)} {basisLabel(priced.selection.tax_basis_or_status)} pour la ligne</> : null}.
              </span>
            ) : quoteOnly ? (
              <span className="text-ink-2" data-codes="QUOTE_ONLY">Indiquez la quantité et demandez un devis.</span>
            ) : (
              <span className="text-ink-2" data-codes={current.line.error_codes.join(" ")}>Pour {quantity} : {codesMessage(current.line.error_codes)}</span>
            )}
          </p>

          {hasAccessories && (
            <>
              <AccessoryPicker
                accessories={split.accessories.map((a) => ({ key: a.public_item_key, name: accessoryName(a), image_sha256: a.image_sha256, rows: a.rows }))}
                picked={picked}
                onPick={(key, on) => setPicked((p) => {
                  const { [key]: _gone, ...rest } = p;
                  return on ? { ...p, [key]: String(minimumOf(key)) } : rest;
                })}
                onQuantity={(key, raw) => setPicked((p) => (p[key] === undefined ? p : { ...p, [key]: raw }))}
                lineOf={accessoryQuote}
                minimumOf={minimumOf}
              />
              <div className="space-y-1 text-sm" data-testid="order-summary" aria-live="polite">
                {wanted.map((w, n) => {
                  return (
                    <p key={w.draft.public_item_key} className="flex justify-between gap-3" data-testid="summary-line">
                      <span className="min-w-0">{w.text}</span>
                      <span className="tabular shrink-0">{lineAmount(n)}</span>
                    </p>
                  );
                })}
                <p className="flex justify-between gap-3 border-t border-line pt-1 font-semibold" data-testid="summary-total">
                  <span>Total</span>
                  <span className="tabular">{totalText}</span>
                </p>
                {comboFailed && <p role="status" className="text-xs text-caution" data-testid="summary-unavailable">Les prix ne peuvent pas être vérifiés pour le moment.</p>}
                {productOff && pickedRows.length === 0 && <p className="text-ink-2" data-testid="accessories-only-hint">Cochez au moins un accessoire.</p>}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {addButtons}
                <button type="button" onClick={toggleAccessoriesOnly} className="inline-flex min-h-[44px] items-center text-sm font-medium underline lg:ml-auto" data-testid="accessories-only">
                  {productOff ? "Commander aussi ce produit" : "Commander seulement les accessoires"}
                </button>
              </div>
            </>
          )}

          <div role="status" aria-live="polite" className="text-sm">
            {feedback && (
              <p className={feedback.kind === "ok" ? "text-positive" : "text-signal"} data-codes={feedback.kind === "error" ? feedback.codes.join(" ") : undefined}>
                {feedback.kind === "ok" ? "✓ " : ""}
                {feedback.text}{" "}
                {feedback.kind === "ok" && (
                  <Link href="/panier" className="font-medium text-ink underline">Voir le panier</Link>
                )}
              </p>
            )}
            {!feedback && inCart && <p className="text-ink-2">Déjà dans le panier : {inCart.quantity} (un nouvel ajout s&apos;additionne à cette ligne).</p>}
          </div>
          <PriceGrid pack={pack !== null} rows={item.rows} selectedRateId={priced?.selection?.rate_id ?? null} />
          {description && <p className="whitespace-pre-line leading-relaxed text-ink-2">{description}</p>}
          {children}
        </div>
      </div>
      {gallery && <div className="order-2 min-w-0 lg:order-1 lg:sticky lg:top-56" data-testid="product-gallery">{isValidElement(gallery) ? cloneElement(gallery as ReactElement<{ focusSha?: string | null }>, { focusSha: item?.own_image_sha256 ?? null }) : gallery}</div>}
    </section>
  );
}
