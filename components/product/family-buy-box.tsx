"use client";

/**
 * Fiche Famille V5 (02 UX-C07 à C10) : intro pleine largeur (nom, texte court, « Réf. PI-… » de la variante, actions), puis zone produit 6/6 (galerie à
 * gauche ; axes et encadré d'achat gris à droite), puis les détails passés par la page, puis le tableau « Accessoires compatibles ». Variante → référence
 * → paliers publiés → quantité → « Ajouter au panier » (UNE action principale, UX-P10). Le prix pour la quantité saisie est demandé au SERVEUR (aperçu C0
 * `selectPrice`, à l'instant serveur) ; le navigateur ne calcule ni ne choisit aucun prix. Aucun bouton fixe sur mobile (01 UX-C01, décision EC du 13/12).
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
import { lotValue, openingKey } from "@/lib/site-catalog/conditionnement";
import { nextTierFrom } from "@/lib/site-catalog/tier-text";
import { ACCESSORY_AXIS, TYPE_AXIS, isShown, splitAccessories } from "@/lib/site-catalog/variant-choice";
import { shortRef } from "@/lib/site-catalog/short-ref";
import { PriceGrid, type PriceGridRow } from "@/components/product/price-grid";
import { VariantSelector, type SelectorAxis } from "@/components/product/variant-selector";
import { ProductTabs, type ProductTab } from "@/components/product/product-tabs";
import { previewCart } from "@/components/site/api";
import { useOpeningMetrics } from "@/components/site/use-opening-metrics";
import { codeMessage, codesMessage, reportCodes } from "@/components/site/codes";
import { ACCESSORY_OF, axesText, axisValue, basisLabel, money, price, type AxisDisplay } from "@/components/site/format";
import type { PreviewJson, PreviewLineJson } from "@/lib/site-business/client-types";
import { COMMERCIAL_STATE_LABEL, commercialStateOf, type CommercialState } from "@/lib/site-catalog/commercial-state";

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
  /** État commercial (lot E2, décision de l'Owner du 18/12) : la mention à la place du prix, pas de panier, le devis en action principale. Absent = vendable. */
  commercial_state?: CommercialState;
  /** Caractéristiques publiques de l'article (famille, puis article prioritaire ; ni Pastille, Teinte, Reflet, ni « Filtre : ») : onglet Caractéristiques (B16). */
  characteristics?: { label: string; value: string }[];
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


/**
 * Quantité de départ (01 C06, test R05 du studio : « palier 5 puis fiche qte=5 ») : un entier lu par `readQuantity` ; plus bas que le minimum du modèle, il est
 * remonté au minimum avec le message habituel ; une valeur invalide (ou absente) est ignorée et la fiche part du minimum. Jamais « 0 » (mode accessoires seuls).
 */
export function startQuantity(raw: string | undefined, minimum: number): { raw: string; note: string | null } {
  const start = { raw: String(minimum), note: null };
  if (raw === undefined) return start;
  const verdict = readQuantity(raw, minimum, MAX_QUANTITY);
  if (verdict.ok) return { raw: String(verdict.quantity), note: null };
  return verdict.reason === "minimum" ? { raw: String(minimum), note: `Quantité remise au minimum de commande : ${minimum}.` } : start;
}

/** Sous la quantité d'un article qui ne se vend qu'au devis (« sur devis », « sur demande », « temporairement indisponible »). */
const QUOTE_HINT = "Indiquez la quantité et demandez un devis.";

export function FamilyBuyBox({
  familyName,
  familySlug,
  description,
  schema,
  items,
  initialKey,
  initialQuantity,
  gallery,
  notice,
  badge,
  actions,
  sheetActions,
  tabs = [],
  delivery,
  children,
  apercu,
}: {
  familyName: string;
  familySlug: string;
  description?: string;
  schema: SelectorAxis[];
  items: BuyBoxItem[];
  initialKey?: string | undefined;
  /** `?quantite=` de l'adresse (studio du catalogue, 01 C06) : quantité de départ du produit, jamais un ajout au panier. */
  initialQuantity?: string | undefined;
  gallery?: ReactNode;
  notice?: ReactNode;
  /** Pastille « Promo », collée au-dessus du nom (L3, maquette V5 .pdp-promo) ; rendue par la page. */
  badge?: ReactNode;
  /** Actions de l'intro (« Une question ? »), rendues par la page. */
  actions?: ReactNode;
  /** Q18-016 et 017 : « Fiche produit », « Ma sélection » et « Comparer », groupés sous l'encadré d'achat, près des caractéristiques. */
  sheetActions?: ReactNode;
  /** Onglets des détails rendus par la page (Description, Documents) ; l'onglet Caractéristiques, qui suit la variante choisie, est ajouté ici. Sous la zone
   * produit, AVANT le tableau des accessoires (Owner, 13/12). */
  tabs?: readonly ProductTab[];
  /** Délai publié, écrit dans l'encadré d'achat ; absent s'il n'y en a pas. */
  delivery?: ReactNode;
  /** Sous l'encadré d'achat (« Également dans »). */
  children?: ReactNode;
  /** Q18-062 : aperçu d'un produit non créé. Le choix des variantes reste ; ni référence, ni prix, ni quantité, ni panier, ni devis, aucun appel au serveur. */
  apercu?: { mediaBase: string };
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
  useOpeningMetrics("views", apercu ? [] : [selectedKey]);
  const [qtyRaw, setQtyRaw] = useState(() => startQuantity(initialQuantity, minimumQuantity(items.find((i) => i.public_item_key === selectedKey)?.rows ?? [])).raw);
  const [quote, setQuote] = useState<Quote>({ state: "idle" });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  // États ajoutés par DA5, déclarés APRÈS ceux d'avant : leur ordre d'appel ne change pas.
  // Un accessoire avec un état commercial ne se coche pas (Q4 d'EC, 18/12) : `?article=` ouvre alors la fiche du produit, rien de coché.
  const [picked, setPicked] = useState<Record<string, string>>(() => (initialAccessory && commercialStateOf(initialAccessory) === null ? { [initialAccessory.public_item_key]: String(minimumQuantity(initialAccessory.rows)) } : {}));
  const qtyId = useRef(`qty-${familySlug}`).current;
  const item = items.find((i) => i.public_item_key === selectedKey);
  // Lot E2 : « Prix sur demande » ou « Temporairement indisponible » pour la variante affichée ; null = vendable.
  const itemState = commercialStateOf(item);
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
  const pickedRows = split.accessories.filter((a) => picked[a.public_item_key] !== undefined && commercialStateOf(a) === null);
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
  const [qtyNote, setQtyNote] = useState<string | null>(() => startQuantity(initialQuantity, minimumQuantity(items.find((i) => i.public_item_key === selectedKey)?.rows ?? [])).note);
  // Une réponse de l'aperçu est arrivée (ligne ou erreur) : dès lors elle seule donne le grand prix (décision EC du 13/12, storefront:297-298).
  const [answered, setAnswered] = useState(false);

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

  // Adresse partageable de la variante choisie (sans rechargement). `?quantite=` (studio du catalogue, 01 C06) est un transfert ponctuel : lu une fois au départ,
  // puis retiré de l'adresse ; un rechargement ou un partage ne remet pas une ancienne quantité (EC, 13/12).
  useEffect(() => {
    if (!item || apercu) return;
    const url = new URL(window.location.href);
    const transferred = url.searchParams.has("quantite");
    url.searchParams.delete("quantite");
    if (transferred || url.searchParams.get("article") !== item.public_item_key) {
      url.searchParams.set("article", item.public_item_key);
      window.history.replaceState(window.history.state, "", url.pathname + url.search);
    }
  }, [item]);

  // Prix pour la quantité saisie : aperçu serveur, différé de 300 ms, annulé si la saisie change.
  useEffect(() => {
    // Article avec un état commercial : aucun palier, donc aucun prix à demander (la mention suffit ; le devis repasse par l'aperçu au clic).
    if (apercu || !item || quantity === null || quantity === 0 || commercialStateOf(item) !== null) {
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
        setAnswered(true);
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
    if (apercu || !hasAccessories || wanted.length === 0) {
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
    if (itemState !== null && wanted[n]!.draft.public_item_key === item?.public_item_key) return COMMERCIAL_STATE_LABEL[itemState];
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
  // Décision EC du 13/12 (storefront:297-298) : avant la première réponse, le grand prix est le palier que selectPrice a retenu au serveur pour la quantité
  // affichée EXACTEMENT, pour l'article affiché (même source que la grille, aucun calcul local) ; sinon aucun prix. Dès qu'une réponse arrive, elle fait foi (D3).
  // Marqueur `data-rate-id` / `data-tier` : sur la grille quand elle est affichée, sinon sur le grand prix ; un seul marqueur par palier dans la page.
  const opening =
    !answered && item && quantity !== null && (quote.state === "idle" || (quote.state === "loading" && quote.key === item.public_item_key && quote.quantity === quantity))
      ? item.rows.find((r) => r.selected && r.rate_id !== null && r.unit_amount !== null && r.tier_quantity === quantity) ?? null
      : null;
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
  const pack = lotValue(item.variant_axes);
  const inCart = lines.find((l) => l.public_item_key === item.public_item_key);
  // « Prix sur devis » (fenêtre `rq-`) : aucun montant, pas d'« Ajouter au panier » ; la demande de devis part directement de la fiche.
  const quoteOnly =
    ((item.rows ?? []).length > 0 && (item.rows ?? []).every((r) => !r.selected && r.error_codes?.length === 1 && r.error_codes[0] === "QUOTE_ONLY")) ||
    (current?.state === "line" && current.line.error_codes?.length === 1 && current.line.error_codes[0] === "QUOTE_ONLY");
  // Le produit sur devis ne s'achète pas : quand il est dans la configuration, le devis est l'action principale. En « accessoires seuls », il n'y est plus : les
  // accessoires chiffrés restent achetables (02 UX-C10, V5).
  const quoteFirst = (quoteOnly || itemState !== null) && !productOff;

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
          suggestions: split.accessories.filter((a) => commercialStateOf(a) === null && !lines.some((l) => l.public_item_key === a.public_item_key)).slice(0, 3).map((a) => {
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
            ? { kind: "ok", text: `Ajouté au panier — ${q} × ${shown}, ${price(l.selection!.unit_amount, l.selection!.tax_basis_or_status)}${pack && asked[0]!.draft.public_item_key === item.public_item_key ? " chacun" : " l'unité"}.` }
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

  const count = wanted.length;
  // Libellé du prix (V5, ecrans.js) : « Prix du conditionnement » et le nom du conditionnement, « chacun », la grille et « Pour N × lot » pour un lot
  // (jamais « l'unité » pour un lot, 02 §9.1). L'unité (`lotValue` nul : « Unitaire ») se dit comme un article sans conditionnement.
  const isPack = pack !== null;
  // Prochain palier (02 §9.1) : le seuil et le vrai prix publié du palier suivant, seulement quand le prix courant est confirmé.
  const nextTier = priced && quantity !== null ? item.rows.find((r) => r.selected && r.unit_amount && r.quantity_min > quantity) ?? null : null;
  // Un seul prix sans prix barré : pas de grille (02 §9.1).
  const showGrid = !(item.rows.length === 1 && item.rows[0]!.selected && !item.rows[0]!.reference_amount);
  const showSummary = hasAccessories && (pickedRows.length > 0 || productOff);
  const addButton = (
    <button
      type="button"
      onClick={() => onAdd()}
      disabled={busy || !addable}
      className="product-add-to-cart min-h-[44px] w-full rounded-[2px] bg-[color:var(--color-brand,#a71c19)] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-[color:var(--color-brand-dark,#8f1815)] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy ? "Vérification…" : hasAccessories ? `Ajouter au panier (${count})` : "Ajouter au panier"}
    </button>
  );
  const addButtons = (
    <div className="purchase-actions grid gap-2.5 max-md:flex max-md:flex-col md:grid-cols-2" data-testid="purchase-actions">
      {!quoteFirst && <div className="min-w-0" data-testid="add-bar">{addButton}</div>}
      <button
        type="button"
        onClick={() => onAdd(true)}
        disabled={busy || !addable}
        className={quoteFirst
          ? "min-h-[44px] w-full rounded-[2px] bg-[color:var(--color-brand,#a71c19)] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-[color:var(--color-brand-dark,#8f1815)] disabled:cursor-not-allowed disabled:opacity-50 md:col-span-2"
          : "min-h-[44px] w-full rounded-[2px] border border-[#bcbec0] bg-white px-4 py-2.5 text-[13px] font-semibold text-ink hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"}
        data-testid="quote-from-family"
      >
        Demander un devis
      </button>
    </div>
  );
  const selectedCount = pickedRows.length;
  // 02 UX-C11 (B16, décision de l'Owner du 13/12) : caractéristiques publiques de la variante choisie, puis ses axes utiles, dédoublonnées par libellé ; DL en 3 colonnes.
  const specs = [...(item.characteristics ?? []), ...axesOf(item).map((a) => ({ label: a.label, value: axisValue(a.value) }))]
    .filter((c, n, all) => c.value.trim() !== "" && all.findIndex((o) => o.label === c.label) === n);
  const specsTab: ProductTab[] = specs.length > 0 ? [{
    id: "caracteristiques",
    label: "Caractéristiques",
    content: (
      <dl className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3" data-testid="product-specs">
        {specs.map((c) => (
          <div key={c.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b border-line py-2.5 text-sm">
            <dt className="text-ink-2">{c.label}</dt>
            <dd className="text-ink [overflow-wrap:anywhere]">{c.value}</dd>
          </div>
        ))}
      </dl>
    ),
  }] : [];
  const descriptionTabs = tabs.filter((t) => t.id === "description");
  const allTabs = [...descriptionTabs, ...specsTab, ...tabs.filter((t) => t.id !== "description")];

  return (
    <div className="min-w-0 [overflow-wrap:anywhere]" data-testid="product-page">
      {notice}
      {/* 7.1 et L3 : intro pleine largeur AVANT les images ; à droite, les actions en liens texte, centrées sur l'intro (ligne de la description). */}
      <div className="pdp-intro grid gap-[18px] min-[1051px]:grid-cols-[minmax(0,1fr)_auto] min-[1051px]:items-center" data-testid="product-heading">
        <div className="min-w-0">
          {badge && <p className="mb-[5px] leading-none">{badge}</p>}
          <h1 id="buy-h" className="scroll-mt-40 text-[32px] font-[650] leading-[1.06] text-ink lg:text-[44px]">{familyName}</h1>
          {description && <p className="mt-2 text-sm text-ink-2" data-testid="product-intro">{description}</p>}
          {!apercu && <p className="mt-1 text-xs text-ink-3" data-testid="selected-variant">Réf. <span data-testid="item-ref" data-key={item.public_item_key}>{shortRef(item.public_item_key)}</span></p>}
        </div>
        <div className="pdp-utility flex flex-wrap items-center gap-x-2.5 gap-y-[7px] md:gap-x-[17px] min-[1051px]:justify-end print:hidden" data-testid="family-lists">
          {actions}
          {hasAccessories && (
            <a href="#pdp-accessoires" className="inline-flex min-h-[39px] items-center gap-1.5 rounded-[2px] border border-line-strong bg-white px-[11px] text-xs font-medium text-ink hover:bg-surface" data-testid="jump-accessories">
              <span aria-hidden="true">⌄</span> Accessoires compatibles ({split.accessories.length})
            </a>
          )}
        </div>
      </div>

      {/* 7.1 : zone produit 6/6, galerie à gauche, axes et achat à droite, alignés en haut. */}
      <section aria-labelledby="buy-h" className="product-layout mt-6 grid grid-cols-1 items-start gap-4 md:gap-[18px] min-[1051px]:grid-cols-2 min-[1051px]:gap-x-8 min-[1051px]:gap-y-6">
        {gallery && <div className="min-w-0" data-testid="product-gallery">{isValidElement(gallery) ? cloneElement(gallery as ReactElement<{ focusSha?: string | null }>, { focusSha: item?.own_image_sha256 ?? null }) : gallery}</div>}
        <div id="pdp-config" className="grid min-w-0 scroll-mt-40 gap-[13px]" data-testid="product-controls">
          <VariantSelector options={split.schema} items={split.items} selectedKey={selectedKey} onSelect={selectVariant} />

          {apercu ? (
            (itemState !== null || delivery) && (
              <div className="grid min-w-0 gap-[14px] border border-[#dedfe1] bg-[#f2f2f3] px-3 py-[14px] md:px-[19px] md:py-5">
                {itemState !== null && <p className="text-2xl font-semibold text-ink" data-testid="commercial-state" data-state={itemState}>{COMMERCIAL_STATE_LABEL[itemState]}</p>}
                {delivery}
              </div>
            )
          ) : (
          <div className="purchase-box grid min-w-0 gap-[14px] border border-[#dedfe1] bg-[#f2f2f3] px-3 py-[14px] md:px-[19px] md:py-5" data-testid="purchase-box">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
              <div className="min-w-0" data-testid="price-block">
                {productOff ? (
                  <p className="text-xl font-semibold text-ink" data-testid="accessories-only-mode">Accessoires seuls</p>
                ) : itemState !== null ? (
                  // Lot E2 : la mention de la variante à la place du prix (ni montant, ni grille, ni palier).
                  <p className="text-2xl font-semibold text-ink" data-testid="commercial-state" data-state={itemState}>{COMMERCIAL_STATE_LABEL[itemState]}</p>
                ) : (
                  <>
                    <span className="block text-xs text-ink-2">{isPack ? "Prix du conditionnement" : "Prix unitaire"}</span>
                    {quoteOnly && <p className="text-2xl font-semibold text-ink" data-testid="product-price-quote">Prix sur devis</p>}
                    {priced?.selection ? (
                      <p className="tabular text-[30px] font-[650] leading-tight tracking-[-0.035em] text-ink lg:text-[40px]" data-testid="product-price" data-rate-id={showGrid ? undefined : priced.selection.rate_id} data-tier={showGrid ? undefined : item.rows.find((r) => r.rate_id === priced.selection!.rate_id)?.tier_quantity}>
                        {money(priced.selection.unit_amount)}
                        {basisLabel(priced.selection.tax_basis_or_status) && <span className="ml-[5px] text-[13px] font-normal tracking-normal text-ink-2" data-testid="price-basis">{basisLabel(priced.selection.tax_basis_or_status)}</span>}
                        {/* V5 : le prix est dit pour le conditionnement, dans le bloc du prix. */}
                        {isPack && <span className="mt-1 block text-sm font-normal tracking-normal text-ink-2" data-testid="price-pack">{pack}</span>}
                      </p>
                    ) : opening && (
                      // Avant la première réponse : le palier du serveur pour la quantité affichée (décision EC du 13/12, storefront:297-298).
                      <p className="tabular text-[30px] font-[650] leading-tight tracking-[-0.035em] text-ink lg:text-[40px]" data-testid="product-price" data-rate-id={showGrid ? undefined : opening.rate_id!} data-tier={showGrid ? undefined : opening.tier_quantity}>
                        {money(opening.unit_amount!)}
                        {basisLabel(opening.tax_basis_or_status) && <span className="ml-[5px] text-[13px] font-normal tracking-normal text-ink-2" data-testid="price-basis">{basisLabel(opening.tax_basis_or_status)}</span>}
                        {isPack && <span className="mt-1 block text-sm font-normal tracking-normal text-ink-2" data-testid="price-pack">{pack}</span>}
                      </p>
                    )}
                  </>
                )}
              </div>
              <div>
                <label htmlFor={qtyId} className="mb-1 block text-sm font-medium">Quantité</label>
                <div className="flex">
                  <button type="button" aria-label="Diminuer la quantité" onClick={() => setQuantity(String(productOff ? 0 : quantity === null ? minimum : Math.max(minimum, quantity - 1)))} className="h-[44px] w-[44px] rounded-l-[2px] border border-line-strong bg-white text-lg">−</button>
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
                  <button type="button" aria-label="Augmenter la quantité" onClick={() => setQuantity(String(productOff || quantity === null ? minimum : Math.min(MAX_QUANTITY, quantity + 1)))} className="h-[44px] w-[44px] rounded-r-[2px] border border-line-strong bg-white text-lg">+</button>
                </div>
                {minimum > 1 && <p id={`${qtyId}-minimum`} className="mt-1 text-sm text-ink-2">Quantité minimale : {minimum}</p>}
                {qtyNote && <p role="status" className="mt-1 text-sm text-ink-2" data-testid="qty-note">{qtyNote}</p>}
              </div>
            </div>
            <p
              id={`${qtyId}-help`}
              className="text-sm empty:hidden"
              aria-live="polite"
              aria-busy={itemState === null && !belowMinimum && quantity !== null && quantity > 0 && (current === null || current.state === "loading")}
              data-testid="qty-price"
              data-quote-state={productOff ? "off" : quantity === null ? "invalid" : itemState !== null ? "commercial" : current === null ? "loading" : current.state}
              data-quote-quantity={current && current.state !== "loading" ? current.quantity : undefined}
            >
              {productOff ? null : verdict?.ok === false ? (
                <span className="text-signal">{quantityMessage(verdict.reason, minimum)}</span>
              ) : quantity === null ? null : itemState !== null ? (
                <span className="text-ink-2" data-codes={itemState}>{QUOTE_HINT}</span>
              ) : current === null || current.state === "loading" ? (
                <span className="text-ink-3">Prix pour {quantity} : vérification…</span>
              ) : current.state === "error" ? (
                <span className="text-signal" data-codes={current.codes.join(" ")}>{current.text}</span>
              ) : priced?.selection ? (
                // À 1 et sans accessoire, pas de total redondant ; au-delà, le sous-total du serveur (02 §9.1).
                quantity > 1 && priced.line_total ? (
                  <span>Pour {pack ? <>{quantity} × {pack}</> : quantity} : <strong>{price(priced.line_total, priced.selection.tax_basis_or_status)}</strong></span>
                ) : null
              ) : quoteOnly ? (
                <span className="text-ink-2" data-codes="QUOTE_ONLY">{QUOTE_HINT}</span>
              ) : (
                <span className="text-ink-2" data-codes={current.line.error_codes.join(" ")}>Pour {quantity} : {codesMessage(current.line.error_codes)}</span>
              )}
            </p>
            {nextTier && (
              <p className="-mt-2 text-sm text-ink-2" data-testid="next-tier">
                Prochain palier : {nextTierFrom(nextTier.quantity_min, pack)} - {price(nextTier.unit_amount!, nextTier.tax_basis_or_status)} chacun.
              </p>
            )}
            {showGrid && itemState === null && <PriceGrid pack={pack !== null} lot={pack} rows={item.rows} selectedRateId={priced?.selection?.rate_id ?? null} />}
            {addButtons}
            {showSummary && (
              <div className="space-y-1 text-sm" data-testid="order-summary" aria-live="polite">
                {wanted.map((w, n) => (
                  <p key={w.draft.public_item_key} className="flex justify-between gap-3" data-testid="summary-line">
                    <span className="min-w-0">{w.text}</span>
                    <span className="tabular shrink-0">{lineAmount(n)}</span>
                  </p>
                ))}
                <p className="flex justify-between gap-3 border-t border-line pt-1 font-semibold" data-testid="summary-total">
                  <span>Total</span>
                  <span className="tabular">{totalText}</span>
                </p>
                {comboFailed && <p role="status" className="text-xs text-caution" data-testid="summary-unavailable">Les prix ne peuvent pas être vérifiés pour le moment.</p>}
                {productOff && selectedCount === 0 && <p className="text-ink-2" data-testid="accessories-only-hint">Cochez au moins un accessoire.</p>}
              </div>
            )}
            <div role="status" aria-live="polite" className="text-sm empty:hidden">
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
            {delivery}
          </div>
          )}
          {sheetActions && <div className="flex flex-wrap items-start gap-2 print:hidden" data-testid="sheet-actions">{sheetActions}</div>}
          {children}
        </div>
      </section>

      <ProductTabs tabs={allTabs} />

      {/* 02 UX-C10 : tableau des accessoires compatibles, sous les détails ; l'ancre du haut y mène directement. */}
      {hasAccessories && (
        <section aria-labelledby="accessoires-h" id="pdp-accessoires" className="mt-[26px] min-w-0 scroll-mt-[185px]" data-testid="accessory-picker">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 id="accessoires-h" className="text-xl font-semibold text-ink">Accessoires compatibles</h2>
            {!apercu && <button type="button" onClick={toggleAccessoriesOnly} className="inline-flex min-h-[44px] items-center text-sm font-medium underline" data-testid="accessories-only">
              {productOff ? "Commander aussi ce produit" : "Commander uniquement les accessoires"}
            </button>}
          </div>
          <AccessoryPicker
            accessories={split.accessories.map((a) => ({ key: a.public_item_key, name: accessoryName(a), image_sha256: a.image_sha256, rows: a.rows, ...(a.commercial_state ? { state: a.commercial_state } : {}) }))}
            picked={picked}
            onPick={(key, on) => setPicked((p) => {
              const { [key]: _gone, ...rest } = p;
              return on ? { ...p, [key]: String(minimumOf(key)) } : rest;
            })}
            onQuantity={(key, raw) => setPicked((p) => (p[key] === undefined ? p : { ...p, [key]: raw }))}
            lineOf={accessoryQuote}
            minimumOf={minimumOf}
            apercu={apercu}
          />
          {!apercu && <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
            <p data-testid="accessories-count">{selectedCount} accessoire{selectedCount > 1 ? "s" : ""} sélectionné{selectedCount > 1 ? "s" : ""}</p>
            <a href="#pdp-config" className="inline-flex min-h-[44px] items-center font-medium underline">Revenir à la configuration ↑</a>
          </div>}
        </section>
      )}
    </div>
  );
}
