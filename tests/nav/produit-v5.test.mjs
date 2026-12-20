// V5, lot PRODUIT (13/12/2026) : prix des accessoires (02 UX-C10, B05), accessoires seuls quand le produit est sur devis (02 UX-C10), demande de devis
// sans remplir le panier (03 UX-C16). Aucun serveur, aucun catalogue : montants de l'oracle de fixture de 02 (Corbeille Halte), références inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = new URL("../../", import.meta.url);
const require = createRequire(import.meta.url);
function load(file, stubs) {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL(file, root), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", code)((name) => {
    if (name in stubs) return stubs[name];
    if (name.startsWith("@/")) {
      const dependency = [".ts", ".tsx"].map((extension) => name.slice(2) + extension).find((candidate) => existsSync(new URL(candidate, root)));
      assert.ok(dependency, name);
      return load(dependency, stubs);
    }
    return require(name);
  }, module, module.exports);
  return module.exports;
}
function nodes(tree, predicate) {
  const found = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
}
const text = (node) => (typeof node === "string" || typeof node === "number" ? String(node) : React.Children.toArray(node?.props?.children).map(text).join(""));
const byTestId = (tree, id) => nodes(tree, (n) => n.props?.["data-testid"] === id);

/** Le moteur de `useState` des tests : chaque appel garde sa place, les setters écrivent pour le rendu suivant. */
function hooks() {
  const values = [], setters = [];
  let cursor = 0;
  return {
    values, setters, reset() { cursor = 0; },
    react: { ...React, useEffect() {}, useId: () => "t", useRef: (current) => ({ current }), useState(initial) {
      const index = cursor++;
      if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
      setters[index] = (next) => { values[index] = typeof next === "function" ? next(values[index]) : next; };
      return [values[index], setters[index]];
    } },
  };
}
const common = (react, extra = {}) => ({
  react,
  "next/link": "a",
  "next/navigation": { useRouter: () => ({ push() {} }) },
  "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, useCart: () => ({ add() {}, lines: [] }) },
  "@/components/site/media-image": { MediaImage: () => null },
  "@/components/site/api": { previewCart() { assert.fail("Pas de requête réseau dans ce test"); } },
  "@/components/checkout/quote-draft": { startQuote() { assert.fail("Pas de devis dans ce test"); } },
  ...extra,
});
const { price } = load("components/site/format.ts", {});

/** Un palier publié, tel que le serveur le rend (`priceRows`) : chiffré, ou « sur devis » quand `amount` est nul. */
const tier = (q, amount) => ({
  tier_quantity: q, quantity_min: q, quantity_max: null, validity_label: null,
  selected: amount !== null, error_codes: amount === null ? ["QUOTE_ONLY"] : [], rate_id: amount === null ? null : `r${q}`,
  unit_amount: amount, currency: amount === null ? null : "EUR", tax_basis_or_status: amount === null ? null : "HT",
});
/** Une ligne d'aperçu serveur acceptée, ou refusée avec ses codes. */
const accepted = (key, quantity, unit, total) => ({ public_item_key: key, variant_axes: {}, quantity, accepted: true, error_codes: [], superseded_by: null, selection: { rate_id: "r", unit_amount: unit, currency: "EUR", tax_basis_or_status: "HT", valid_until_utc: null }, line_total: total });
const refused = (key, quantity, codes) => ({ public_item_key: key, variant_axes: {}, quantity, accepted: false, error_codes: codes, superseded_by: null, selection: null, line_total: null });

// Oracle de 02 UX-C10 (Corbeille Halte, fixture) : PI-900204 7,23 au minimum 5 (36,15 à 5), 6,40 dès 20 (128,00 à 20) ; PI-900203 9,90 minimum 2 ;
// PI-900206 sur devis. PI-900299 (inventé) : palier du minimum sur devis, palier de 10 chiffré.
const ACCESSORIES = [
  { key: "PI-900204", name: "Sac inventé", image_sha256: null, rows: [tier(5, "7.23"), tier(20, "6.40")] },
  { key: "PI-900203", name: "Couvercle inventé", image_sha256: null, rows: [tier(2, "9.90")] },
  { key: "PI-900206", name: "Habillage inventé", image_sha256: null, rows: [tier(1, null)] },
  { key: "PI-900299", name: "Socle inventé", image_sha256: null, rows: [tier(2, null), tier(10, "8.00")] },
];
const MINIMUM = { "PI-900204": 5, "PI-900203": 2, "PI-900206": 1, "PI-900299": 2 };

function picker(picked, quotes = {}, onQuantity = () => {}) {
  const h = hooks();
  const { AccessoryPicker } = load("components/product/accessory-picker.tsx", common(h.react));
  const tree = AccessoryPicker({ accessories: ACCESSORIES, picked, onPick() {}, onQuantity, lineOf: (k) => quotes[k] ?? { state: "pending" }, minimumOf: (k) => MINIMUM[k] });
  const row = (k) => nodes(tree, (n) => n.props?.["data-testid"] === "accessory-row" && n.props["data-key"] === k)[0];
  const cell = (k, id) => { const found = byTestId(row(k), id); assert.equal(found.length, 1, `${k} : une seule cellule ${id}`); return text(found[0]); };
  return { tree, row, price: (k) => cell(k, "accessory-price"), total: (k) => cell(k, "accessory-total") };
}

test("P0-1 accessoire non coché : le prix de SON minimum de commande, jamais un palier plus haut ni 0,01 ; aucun total de ligne", () => {
  const p = picker({});
  assert.equal(p.price("PI-900204"), price("7.23", "HT"), "minimum 5 : 7,23");
  assert.equal(p.price("PI-900203"), price("9.90", "HT"));
  assert.equal(p.price("PI-900206"), "Sur devis");
  assert.equal(p.price("PI-900299"), "Sur devis", "le minimum (2) est sur devis : le palier de 10 n'est pas le prix du minimum");
  for (const a of ACCESSORIES) {
    assert.equal(p.total(a.key), "—", `${a.key} : pas de total tant que rien n'est coché`);
    assert.doesNotMatch(p.price(a.key), /0,01/);
  }
});

test("P0-1 accessoire coché : en cours, en panne ou refusé, jamais le premier palier ; total seulement s'il est confirmé par le serveur", () => {
  const picked = { "PI-900204": "20" };
  let p = picker(picked, { "PI-900204": { state: "pending" } });
  assert.equal(p.price("PI-900204"), "Vérification…");
  assert.equal(p.total("PI-900204"), "—");
  p = picker(picked, { "PI-900204": { state: "failed" } });
  assert.equal(p.price("PI-900204"), "Non vérifiable");
  assert.equal(p.total("PI-900204"), "—");
  p = picker(picked, { "PI-900204": { state: "line", line: refused("PI-900204", 20, ["PRICE_WINDOW_OVERLAP"]) } });
  assert.doesNotMatch(p.price("PI-900204"), /7,23|6,40/, "refusé : aucun montant");
  assert.equal(p.row("PI-900204") && byTestId(p.row("PI-900204"), "accessory-price")[0].props["data-codes"], "PRICE_WINDOW_OVERLAP");
  assert.equal(p.total("PI-900204"), "—");
  p = picker(picked, { "PI-900204": { state: "line", line: refused("PI-900204", 20, ["QUOTE_ONLY"]) } });
  assert.equal(p.price("PI-900204"), "Sur devis");
  assert.equal(p.total("PI-900204"), "—");
  p = picker(picked, { "PI-900204": { state: "line", line: refused("PI-900204", 20, ["PRICE_WINDOW_UNAVAILABLE"]) } });
  assert.equal(p.price("PI-900204"), "Prix non disponible");
  p = picker(picked, { "PI-900204": { state: "line", line: accepted("PI-900204", 20, "6.40", "128.00") } });
  assert.equal(p.price("PI-900204"), price("6.40", "HT"), "coché à 20 : le prix du serveur pour 20");
  assert.equal(p.total("PI-900204"), price("128.00", "HT"));
  p = picker({ "PI-900204": "5" }, { "PI-900204": { state: "line", line: accepted("PI-900204", 5, "7.23", "36.15") } });
  assert.equal(p.total("PI-900204"), price("36.15", "HT"));
});

test("P0-1 B05 : une quantité d'accessoire non entière est refusée et signalée, jamais transformée (« 1,5 » ne devient pas 15)", () => {
  const typed = [];
  let p = picker({ "PI-900204": "5" }, {}, (_k, v) => typed.push(v));
  const input = (t) => nodes(t, (n) => n.type === "input" && n.props.type === "text" && n.props["aria-label"] === "Quantité de Sac inventé")[0];
  input(p.tree).props.onChange({ target: { value: "1,5" } });
  assert.deepEqual(typed, ["1,5"], "la saisie part telle quelle");
  p = picker({ "PI-900204": "1,5" });
  assert.equal(input(p.tree).props["aria-invalid"], true);
  assert.match(text(byTestId(p.row("PI-900204"), "accessory-minimum")[0]), /entière/);
  assert.equal(p.price("PI-900204"), "—", "saisie invalide : aucun prix, pas même celui du minimum");
  assert.equal(p.total("PI-900204"), "—");
});

/** La fiche d'une famille mixte : un produit (palier 1) et deux accessoires (minimums 5 et 2). `productAmount` nul : produit sur devis. */
function buyBox({ productAmount = "100.00", productTier = 1, accessories = true, secondProduct = false, quoteOnlyAccessory = false, extra = {} } = {}) {
  const h = hooks();
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", {
    ...common(h.react),
    "@/components/product/price-grid": { PriceGrid: () => null },
    "@/components/product/variant-selector": { VariantSelector: function VariantSelector() { return null; } },
    "@/components/product/accessory-picker": { AccessoryPicker: function AccessoryPicker() { return null; }, firstTierPrice: () => null },
    ...extra,
  });
  const item = (key, type, accessoire, rows) => ({
    public_item_key: key, variant_axes: { coloris: type === "Produit" ? "rouge" : "rv-none", type, accessoire },
    axes: type === "Produit" ? [{ label: "Coloris", value: "rouge" }, { label: "Type", value: "Produit" }] : [{ label: "Type", value: "Accessoire" }, { label: "Accessoire", value: accessoire }],
    image_sha256: null, rows,
  });
  const props = accessories ? {
    familyName: "Corbeille inventée", familySlug: "corbeille-inventee",
    schema: [{ axis: "coloris", label: "Coloris", values: ["rouge"] }, { axis: "type", label: "Type", values: ["Produit", "Accessoire"] }, { axis: "accessoire", label: "Accessoire", values: ["Sac inventé", "Couvercle inventé"] }],
    items: [item("PI-P1", "Produit", "rv-none", [tier(productTier, productAmount)]), item("PI-A0", "Accessoire", "Sac inventé", [tier(5, "7.23")]), item("PI-A1", "Accessoire", "Couvercle inventé", [tier(2, quoteOnlyAccessory ? null : "9.90")]),
      ...(secondProduct ? [{ ...item("PI-P2", "Produit", "rv-none", [tier(10, "90.00")]), variant_axes: { coloris: "bleu", type: "Produit", accessoire: "rv-none" } }] : [])],
  } : {
    familyName: "Corbeille inventée", familySlug: "corbeille-inventee", schema: [{ axis: "coloris", label: "Coloris", values: ["rouge"] }],
    items: [{ public_item_key: "PI-P1", variant_axes: { coloris: "rouge" }, axes: [{ label: "Coloris", value: "rouge" }], image_sha256: null, rows: [tier(productTier, productAmount)] }],
  };
  let tree;
  // Ordre des états de la fiche : variante, quantité, aperçu, attente, retour, accessoires cochés, aperçu combiné.
  const STATE = { qty: 1, busy: 3, feedback: 4, picked: 5, combo: 6 };
  const render = () => { h.reset(); tree = FamilyBuyBox(props); return tree; };
  render();
  return {
    h, render, tree: () => tree, set(name, value) { h.setters[STATE[name]](value); return render(); }, get: (name) => h.values[STATE[name]],
    addButton: () => nodes(tree, (n) => n.type === "button" && /product-add-to-cart/.test(n.props.className ?? ""))[0],
    quoteButton: () => byTestId(tree, "quote-from-family")[0],
    picker: () => nodes(tree, (n) => typeof n.type === "function" && n.type.name === "AccessoryPicker")[0].props,
    selectVariant: (key) => nodes(tree, (n) => typeof n.type === "function" && n.type.name === "VariantSelector")[0].props.onSelect(key),
  };
}

test("P0-1 fiche : l'état de chaque accessoire coché vient de l'aperçu serveur (en cours, en panne, ligne), jamais « rien »", () => {
  const b = buyBox();
  b.set("picked", { "PI-A0": "5" });
  assert.deepEqual(b.picker().lineOf("PI-A0"), { state: "pending" }, "aperçu pas encore revenu : en cours");
  b.set("combo", { key: JSON.stringify([["PI-P1", 1], ["PI-A0", 5]]), json: null });
  assert.deepEqual(b.picker().lineOf("PI-A0"), { state: "failed" }, "aperçu en échec (réseau, 503) : en panne");
  const line = accepted("PI-A0", 5, "7.23", "36.15");
  b.set("combo", { key: JSON.stringify([["PI-P1", 1], ["PI-A0", 5]]), json: { accepted: true, catalogue_sequence: 7, lines: [accepted("PI-P1", 1, "100.00", "100.00"), line], total_amount: "136.15", currency: "EUR" } });
  assert.deepEqual(b.picker().lineOf("PI-A0"), { state: "line", line });
});

test("P0-1 fiche : un accessoire sous son minimum n'empêche pas de chiffrer l'autre ; le total et l'ajout restent bloqués", () => {
  const b = buyBox();
  let tree = b.set("picked", { "PI-A0": "3", "PI-A1": "2" });
  assert.deepEqual(b.picker().lineOf("PI-A1"), { state: "pending" });
  const line = accepted("PI-A1", 2, "9.90", "19.80");
  // L'aperçu porte les seules lignes valides : le produit et l'accessoire au minimum, pas celui sous son minimum.
  tree = b.set("combo", { key: JSON.stringify([["PI-P1", 1], ["PI-A1", 2]]), json: { accepted: true, catalogue_sequence: 7, lines: [accepted("PI-P1", 1, "100.00", "100.00"), line], total_amount: "119.80", currency: "EUR" } });
  assert.deepEqual(b.picker().lineOf("PI-A1"), { state: "line", line });
  assert.equal(text(byTestId(tree, "summary-total")[0]), "Total", "total incomplet : aucun montant");
  assert.equal(b.addButton().props.disabled, true);
});

test("B05 fiche : la quantité du produit n'est jamais transformée (« 1,5 » reste « 1,5 », signalée)", () => {
  const b = buyBox();
  const input = () => nodes(b.tree(), (n) => n.type === "input" && n.props.id === "qty-corbeille-inventee")[0];
  input().props.onChange({ target: { value: "1,5" } });
  assert.equal(b.get("qty"), "1,5");
  b.render();
  assert.equal(input().props["aria-invalid"], true);
  assert.match(text(byTestId(b.tree(), "qty-price")[0]), /entière/);
});

test("P0-2 produit sur devis : « Commander seulement les accessoires » laisse ajouter les accessoires chiffrés au panier", () => {
  const b = buyBox({ productAmount: null });
  let tree = b.set("picked", { "PI-A0": "5" });
  assert.equal(b.addButton(), undefined, "le produit sur devis est dans la configuration : pas d'achat, le devis est l'action principale");
  assert.match(b.quoteButton().props.className, /bg-\[color:var\(--color-brand/);
  tree = b.set("qty", "0");
  assert.ok(b.addButton(), "accessoires seuls : le bouton d'ajout revient");
  assert.equal(b.addButton().props.disabled, false);
  assert.equal(text(b.addButton()), "Ajouter au panier (1)");
  assert.match(b.quoteButton().props.className, /bg-white/, "le devis redevient l'action secondaire");
  assert.equal(byTestId(tree, "accessories-only-hint").length, 0);
  tree = b.set("picked", {});
  assert.equal(text(byTestId(tree, "accessories-only-hint")[0]), "Cochez au moins un accessoire.", "accessoires seuls sans case cochée : l'invitation le dit");
  assert.equal(b.addButton().props.disabled, true);
});

/** Fiche à devis : aperçu serveur et brouillon de devis enregistrés. */
function quoteBox(previewLines, startQuoteResult = true) {
  const calls = { add: [], push: [], startQuote: [] };
  globalThis.document ??= { activeElement: null };
  globalThis.HTMLElement ??= class {};
  const b = buyBox({ extra: {
    "next/navigation": { useRouter: () => ({ push: (url) => calls.push.push(url) }) },
    "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, useCart: () => ({ add: (...a) => calls.add.push(a), lines: [] }) },
    "@/components/site/api": { previewCart: async (lines) => ({ status: 200, network: false, json: { accepted: true, catalogue_sequence: 42, lines: previewLines(lines), total_amount: null, currency: "EUR" } }) },
    "@/components/checkout/quote-draft": { startQuote: (lines, sequence) => { calls.startQuote.push([lines, sequence]); return startQuoteResult; } },
  } });
  b.set("picked", { "PI-A0": "5" });
  return { b, calls };
}
const allAccepted = (lines) => lines.map((l) => accepted(l.public_item_key, l.quantity, "1.00", "1.00"));

test("P0-3 « Demander un devis » : le brouillon de devis reçoit la configuration, le panier n'est pas touché, puis /devis", async () => {
  const { b, calls } = quoteBox(allAccepted);
  await b.quoteButton().props.onClick();
  assert.equal(calls.add.length, 0, "le panier n'est jamais rempli par le devis (03 UX-C16)");
  assert.equal(calls.startQuote.length, 1);
  const [lines, sequence] = calls.startQuote[0];
  assert.equal(sequence, 42, "la génération de l'aperçu");
  assert.deepEqual(lines.map((l) => [l.public_item_key, l.quantity]), [["PI-P1", 1], ["PI-A0", 5]], "le produit et l'accessoire coché, à LEUR quantité");
  assert.deepEqual(Object.keys(lines[0]).sort(), ["axes", "family_name", "family_slug", "public_item_key", "quantity", "variant_axes"], "exactement une ligne de panier (DraftLine)");
  assert.deepEqual(calls.push, ["/devis"]);
});

test("P0-3 devis refusé par le brouillon : pas de navigation, « Rien n'a été envoyé au devis », panier intact", async () => {
  const { b, calls } = quoteBox(allAccepted, false);
  await b.quoteButton().props.onClick();
  assert.equal(calls.add.length, 0);
  assert.deepEqual(calls.push, []);
  b.render();
  assert.match(b.get("feedback")?.text ?? "", /Rien n'a été envoyé au devis/);
});

test("P0-3 devis impossible selon l'aperçu (ligne retirée) : ni brouillon, ni navigation, ni panier", async () => {
  const { b, calls } = quoteBox((lines) => lines.map((l, n) => (n === 1 ? refused(l.public_item_key, l.quantity, ["ITEM_RETIRED"]) : accepted(l.public_item_key, l.quantity, "1.00", "1.00"))));
  await b.quoteButton().props.onClick();
  assert.equal(calls.add.length, 0);
  assert.equal(calls.startQuote.length, 0);
  assert.deepEqual(calls.push, []);
  assert.match(b.get("feedback")?.text ?? "", /Rien n'a été envoyé au devis/);
});

/** Boutons de liste : la variante ronde des cartes (demande CATALOGUE via EC, V5 .cx-fav). */
function listButtons(lists, toggled = []) {
  const h = hooks();
  const mod = load("components/site/list-buttons.tsx", {
    react: h.react,
    "@/components/site/local-list": {
      KEYS: { wishlist: "w", compare: "c" }, LIMITS: { w: 50, c: 4 },
      useLocalList: (key) => lists[key] ?? [],
      useCompareSlots: () => (lists.c ?? []).map((slug) => ({ id: slug, slug })).concat(lists.copies ?? []),
      toggleInList: (key, slug) => { toggled.push([key, slug]); return lists.result ?? "added"; },
    },
  });
  return { h, ...mod };
}
/** Déplie les sous-composants (fonctions) d'un arbre rendu, pour lire le DOM final. */
const expand = (node) => {
  if (!node || typeof node !== "object") return node;
  if (typeof node.type === "function") return expand(node.type(node.props));
  const children = node.props?.children;
  if (children === undefined) return node;
  return { ...node, props: { ...node.props, children: Array.isArray(children) ? children.map(expand) : expand(children) } };
};
const srText = (tree) => nodes(tree, (n) => /\bsr-only\b/.test(n.props?.className ?? "")).map(text).join("");

test("list-buttons « icon » : cercle de 34 dans une cible de 44, texte gardé pour les lecteurs d'écran, état par aria-pressed", () => {
  const toggled = [];
  let b = listButtons({ w: [], c: [] }, toggled);
  let tree = expand(b.WishlistButton({ slug: "banc-invente", name: "Banc inventé", variant: "icon" }));
  assert.equal(tree.type, "button");
  assert.equal(tree.props["aria-pressed"], false);
  assert.match(tree.props.className, /h-\[44px\].*w-\[44px\]|w-\[44px\].*h-\[44px\]/, "cible tactile de 44");
  const circle = nodes(tree, (n) => n.type === "span" && /rounded-full/.test(n.props.className ?? ""))[0];
  assert.match(circle.props.className, /h-\[34px\]/);
  assert.equal(circle.props["aria-hidden"], "true");
  assert.equal(srText(tree), "Ma sélection : Banc inventé");
  tree.props.onClick();
  assert.deepEqual(toggled.pop(), ["w", "banc-invente"]);
  b = listButtons({ w: ["banc-invente"], c: [] });
  tree = expand(b.WishlistButton({ slug: "banc-invente", name: "Banc inventé", variant: "icon" }));
  assert.equal(tree.props["aria-pressed"], true);
  assert.match(nodes(tree, (n) => n.type === "span" && /rounded-full/.test(n.props.className ?? ""))[0].props.className, /border-brand/);
  b = listButtons({ w: [], c: [] }, toggled);
  b.h.reset();
  tree = expand(b.CompareButton({ slug: "banc-invente", name: "Banc inventé", variant: "icon" }));
  const button = nodes(tree, (n) => n.type === "button")[0];
  assert.equal(button.props["aria-pressed"], false);
  assert.equal(srText(button), "Comparer : Banc inventé");
  button.props.onClick();
  assert.deepEqual(toggled.pop(), ["c", "banc-invente"]);
});

test("Comparer plein (V5, 02 UX-C13) : « Maximum atteint… configurations… Retirez-en une », sans retrait automatique, pour les deux variantes", () => {
  for (const variant of [undefined, "icon"]) {
    const b = listButtons({ w: [], c: ["a", "b", "c", "d"], result: "max" });
    b.h.reset();
    let tree = expand(b.CompareButton({ slug: "e", name: "E", variant }));
    nodes(tree, (n) => n.type === "button")[0].props.onClick();
    b.h.reset();
    tree = expand(b.CompareButton({ slug: "e", name: "E", variant }));
    const alert = nodes(tree, (n) => n.props?.role === "alert")[0];
    assert.equal(text(alert), "Maximum atteint : 4 configurations à comparer. Retirez-en une pour en ajouter une autre.", "relecture PARCOURS P3 : ce sont des configurations");
  }
});

test("défaut D (SOURCES) : « 3 » entouré d'espaces n'est pas une quantité ; sous le minimum de 5, rien ne part (ajout ni devis)", () => {
  for (const accessories of [true, false]) {
    for (const raw of [" 3", "3 ", " 5", "5 "]) {
      const b = buyBox({ productTier: 5, accessories });
      b.set("qty", raw);
      assert.equal(b.addButton().props.disabled, true, `${accessories ? "mixte" : "simple"} « ${raw} » : pas d'ajout`);
      assert.equal(b.quoteButton().props.disabled, true, `« ${raw} » : pas de devis`);
      assert.match(text(byTestId(b.tree(), "qty-price")[0]), /entière/);
    }
  }
});

test("famille sans accessoires (02 §9.2) : sous le minimum, ni ajout ni devis, l'erreur est près du champ ; au minimum, tout repart", () => {
  const b = buyBox({ productTier: 5, accessories: false });
  b.set("qty", "3");
  assert.equal(b.addButton().props.disabled, true);
  assert.equal(b.quoteButton().props.disabled, true);
  assert.equal(text(byTestId(b.tree(), "qty-price")[0]), "Quantité minimale : 5");
  b.set("qty", "5");
  assert.equal(b.addButton().props.disabled, false);
  assert.equal(b.quoteButton().props.disabled, false);
});

// ---- Relecture PARCOURS de e5b79024 (P2-1, P2-2, P3) ----
test("P3 PARCOURS : UNE lecture de quantité pour le produit et les accessoires, un seul verdict ; espaces, virgule, vide, hors borne = « entière », jamais nettoyés", async () => {
  const { readQuantity } = await import("../../components/product/minimum-quantity.ts");
  const MAX = 1000000;
  for (const raw of ["5 ", " 5", " 1", "1,5", "", "-2", "+3", "1e3", "1000001", "12345678"]) assert.deepEqual(readQuantity(raw, 5, MAX), { ok: false, reason: "integer" }, `« ${raw} »`);
  assert.deepEqual(readQuantity("3", 5, MAX), { ok: false, reason: "minimum" });
  assert.deepEqual(readQuantity("0", 5, MAX), { ok: false, reason: "minimum" });
  assert.deepEqual(readQuantity("0", 1, MAX), { ok: false, reason: "integer" }, "minimum 1 : zéro n'est pas une quantité");
  assert.deepEqual(readQuantity("5", 5, MAX), { ok: true, quantity: 5 });
  assert.deepEqual(readQuantity("1000000", 1, MAX), { ok: true, quantity: 1000000 });
});

test("P3 PARCOURS : le bouton est inactif dès que « entière » ou « minimum » s'affiche (« 5 » suivi d'une espace, « 1 » précédé d'une espace, minimum 5)", () => {
  for (const raw of ["5 ", " 1"]) {
    const b = buyBox({ productTier: 5 });
    b.set("qty", raw);
    assert.match(text(byTestId(b.tree(), "qty-price")[0]), /entière/);
    assert.equal(b.addButton().props.disabled, true);
    assert.equal(b.quoteButton().props.disabled, true);
    const p = picker({ "PI-900204": raw });
    assert.match(text(byTestId(p.row("PI-900204"), "accessory-minimum")[0]), /entière/);
    const box = buyBox();
    box.set("picked", { "PI-A0": raw });
    assert.equal(box.addButton().props.disabled, true, `accessoire « ${raw} » : bouton inactif`);
  }
});

test("P2-1 PARCOURS : quantité du produit invalide (« 1,5 » ou vide) avec un accessoire coché : aucun total, ni dans le récapitulatif ni dans la barre", () => {
  for (const raw of ["1,5", ""]) {
    const b = buyBox();
    b.set("picked", { "PI-A0": "5" });
    b.set("qty", raw);
    const tree = b.set("combo", { key: JSON.stringify([["PI-A0", 5]]), json: { accepted: true, catalogue_sequence: 7, lines: [accepted("PI-A0", 5, "7.23", "36.15")], total_amount: "36.15", currency: "EUR" } });
    assert.equal(text(byTestId(tree, "summary-total")[0]), "Total", `« ${raw} » : pas de total sans le produit`);
    assert.doesNotMatch(text(byTestId(tree, "add-bar")[0]), /36,15/);
    assert.doesNotMatch(text(byTestId(tree, "order-summary")[0]), /36,15/);
    assert.equal(b.addButton().props.disabled, true);
  }
  // « Accessoires seuls » : le produit n'est pas commandé, le total des accessoires s'affiche.
  const b = buyBox();
  b.set("picked", { "PI-A0": "5" });
  b.set("qty", "0");
  const tree = b.set("combo", { key: JSON.stringify([["PI-A0", 5]]), json: { accepted: true, catalogue_sequence: 7, lines: [accepted("PI-A0", 5, "7.23", "36.15")], total_amount: "36.15", currency: "EUR" } });
  assert.match(text(byTestId(tree, "summary-total")[0]), /36,15/);
});

test("P2-2 PARCOURS : un accessoire sans aucun prix publié affiche « Prix non disponible », jamais « Refus sans code. »", () => {
  const h = hooks();
  const { AccessoryPicker } = load("components/product/accessory-picker.tsx", common(h.react));
  const accessories = [{ key: "PI-NOPRICE", name: "Sans prix inventé", image_sha256: null, rows: [] }];
  for (const [picked, quote] of [[{}, null], [{ "PI-NOPRICE": "1" }, { state: "line", line: refused("PI-NOPRICE", 1, []) }]]) {
    const tree = AccessoryPicker({ accessories, picked, onPick() {}, onQuantity() {}, lineOf: () => quote, minimumOf: () => 1 });
    assert.equal(text(byTestId(tree, "accessory-price")[0]), "Prix non disponible");
  }
});

test("P3 PARCOURS (02 UX-C10) : « Commander aussi ce produit » remet la quantité d'avant si elle est encore valide, sinon le minimum en le disant", () => {
  const b = buyBox();
  b.set("qty", "7");
  const toggle = () => byTestId(b.tree(), "accessories-only")[0].props.onClick();
  toggle();
  b.render();
  assert.equal(b.get("qty"), "0");
  toggle();
  b.render();
  assert.equal(b.get("qty"), "7", "la quantité d'avant revient");
  assert.equal(byTestId(b.tree(), "qty-note").length, 0);
  // Pendant « accessoires seuls », on choisit un modèle au minimum de 10 : la quantité d'avant (7) n'est plus valide, le minimum revient et la phrase le dit.
  const m = buyBox({ secondProduct: true });
  m.set("qty", "7");
  byTestId(m.tree(), "accessories-only")[0].props.onClick();
  m.render();
  m.selectVariant("PI-P2");
  m.render();
  assert.equal(m.get("qty"), "0", "le mode « accessoires seuls » reste actif au changement de modèle");
  byTestId(m.tree(), "accessories-only")[0].props.onClick();
  m.render();
  assert.equal(m.get("qty"), "10");
  assert.equal(text(byTestId(m.tree(), "qty-note")[0]), "Quantité remise au minimum de commande : 10.");
});

test("P2 PARCOURS (02 §9.2) : changer de modèle garde la quantité si elle vaut pour le nouveau ; sinon le minimum, en le disant", () => {
  const b = buyBox({ secondProduct: true });
  b.set("qty", "50");
  b.selectVariant("PI-P2");
  b.render();
  assert.equal(b.get("qty"), "50", "50 vaut pour un minimum de 10 : gardé");
  assert.equal(byTestId(b.tree(), "qty-note").length, 0);
  const c = buyBox({ secondProduct: true });
  c.set("qty", "7");
  c.selectVariant("PI-P2");
  c.render();
  assert.equal(c.get("qty"), "10");
  assert.equal(text(byTestId(c.tree(), "qty-note")[0]), "Quantité remise au minimum de commande : 10.");
  const d = buyBox({ secondProduct: true });
  d.set("qty", "1,5");
  d.selectVariant("PI-P2");
  d.render();
  assert.equal(d.get("qty"), "1,5", "une saisie non entière n'est jamais réécrite : elle reste signalée");
});

test("Rappel DA6 du tiroir (TRANSACTION d2b676c7) : un accessoire sur devis porte quoteOnly ; un accessoire chiffré non ; jamais de prix inventé", async () => {
  const calls = [];
  globalThis.document ??= { activeElement: null };
  globalThis.HTMLElement ??= class {};
  const { firstTierPrice } = load("components/product/accessory-picker.tsx", common(React));
  const b = buyBox({ quoteOnlyAccessory: true, extra: {
    "@/components/product/accessory-picker": { AccessoryPicker: function AccessoryPicker() { return null; }, firstTierPrice },
    "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, useCart: () => ({ add: (...a) => calls.push(a), lines: [] }) },
    "@/components/site/api": { previewCart: async (lines) => ({ status: 200, network: false, json: { accepted: true, catalogue_sequence: 7, lines: lines.map((l) => accepted(l.public_item_key, l.quantity, "100.00", "100.00")), total_amount: "100.00", currency: "EUR" } }) },
  } });
  await b.addButton().props.onClick();
  assert.equal(calls.length, 1, "le produit seul");
  const suggestions = calls[0][2].recall.suggestions;
  assert.deepEqual(suggestions.map((s) => [s.draft.public_item_key, s.quoteOnly === true, s.price === null]), [["PI-A0", false, false], ["PI-A1", true, true]]);
});

test("relecture PARCOURS P3 : décocher « Comparer » d'une famille qui a d'autres configurations prévient d'abord ; le second clic retire tout", () => {
  for (const variant of [undefined, "icon"]) {
    const toggled = [];
    const b = listButtons({ w: [], c: ["banc-rivage", "table"], copies: [{ id: "banc-rivage~1", slug: "banc-rivage" }] }, toggled);
    b.h.reset();
    let tree = expand(b.CompareButton({ slug: "banc-rivage", name: "Banc", variant }));
    nodes(tree, (n) => n.type === "button")[0].props.onClick();
    assert.deepEqual(toggled, [], "premier clic : rien n'est retiré");
    b.h.reset();
    tree = expand(b.CompareButton({ slug: "banc-rivage", name: "Banc", variant }));
    assert.equal(text(byTestId(tree, "compare-copies-warning")[0]), "Ce produit a 2 configurations dans le comparateur : cliquez de nouveau pour toutes les retirer.");
    nodes(tree, (n) => n.type === "button")[0].props.onClick();
    assert.deepEqual(toggled, [["c", "banc-rivage"]], "second clic : retiré");
  }
  // Sans copie : un seul clic retire, sans avertissement.
  const toggled = [];
  const b = listButtons({ w: [], c: ["table"] }, toggled);
  b.h.reset();
  const tree = expand(b.CompareButton({ slug: "table", name: "Table" }));
  nodes(tree, (n) => n.type === "button")[0].props.onClick();
  assert.deepEqual(toggled, [["c", "table"]]);
});

test("B16 (décision de l'Owner du 13/12) et 02 UX-C11 : onglet Caractéristiques de la variante choisie, après Description et avant Documents ; absent sans caractéristique", () => {
  const b = buyBox({ secondProduct: true });
  const props = (tree) => nodes(tree, (n) => typeof n.type === "function" && n.type.name === "ProductTabs")[0].props;
  // Sans caractéristique publiée : seuls les axes utiles de la variante (Coloris), jamais « Type ».
  let tabs = props(b.tree()).tabs;
  assert.deepEqual(tabs.map((t) => t.id), ["caracteristiques"]);
  const specs = (tab) => nodes(tab.content, (n) => n.type === "div" && n.key).map((d) => text(d));
  assert.deepEqual(specs(tabs[0]), ["ColorisRouge"]);
  const h = hooks();
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", {
    ...common(h.react),
    "@/components/product/price-grid": { PriceGrid: () => null },
    "@/components/product/variant-selector": { VariantSelector: function VariantSelector() { return null; } },
    "@/components/product/accessory-picker": { AccessoryPicker: function AccessoryPicker() { return null; }, firstTierPrice: () => null },
  });
  const tree = FamilyBuyBox({
    familyName: "Banc inventé", familySlug: "banc-invente", schema: [{ axis: "longueur", label: "Longueur", values: ["150"] }],
    items: [{ public_item_key: "PI-1", variant_axes: { longueur: "150" }, axes: [{ label: "Longueur", value: "150" }], image_sha256: null, rows: [tier(1, "10.00")],
      characteristics: [{ label: "Matière", value: "Acier" }, { label: "Longueur", value: "150 cm" }] }],
    tabs: [{ id: "documents", label: "Documents", content: null }, { id: "description", label: "Description", content: null }],
  });
  tabs = props(tree).tabs;
  assert.deepEqual(tabs.map((t) => t.id), ["description", "caracteristiques", "documents"], "ordre V5");
  assert.deepEqual(specs(tabs[1]), ["MatièreAcier", "Longueur150 cm"], "la caractéristique publiée l'emporte sur l'axe de même libellé, sans doublon");
  const none = FamilyBuyBox({ familyName: "X", familySlug: "x", schema: [], items: [{ public_item_key: "PI-2", variant_axes: {}, axes: [], image_sha256: null, rows: [tier(1, "1.00")] }] });
  assert.deepEqual(props(none).tabs, [], "ni caractéristique ni axe : aucun onglet, aucun bloc vide");
});

test("R05 (01 C06, studio du catalogue) : « ?quantite= » donne la quantité de départ ; sous le minimum, remontée avec le message ; invalide, ignorée ; aucun ajout au panier", () => {
  const added = [];
  const render = (initialQuantity, minimum = 5) => {
    const h = hooks();
    const { FamilyBuyBox, startQuantity } = load("components/product/family-buy-box.tsx", {
      ...common(h.react),
      "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, useCart: () => ({ add(...a) { added.push(a); }, lines: [] }) },
      "@/components/product/price-grid": { PriceGrid: () => null },
      "@/components/product/variant-selector": { VariantSelector: function VariantSelector() { return null; } },
      "@/components/product/accessory-picker": { AccessoryPicker: function AccessoryPicker() { return null; }, firstTierPrice: () => null },
    });
    const tree = FamilyBuyBox({
      familyName: "Banc inventé", familySlug: "banc-invente", schema: [], initialQuantity,
      items: [{ public_item_key: "PI-1", variant_axes: {}, axes: [], image_sha256: null, rows: [tier(minimum, "10.00"), tier(20, "8.00")] }],
    });
    const input = nodes(tree, (n) => n.type === "input" && n.props.id === "qty-banc-invente")[0];
    return { value: input.props.value, note: byTestId(tree, "qty-note").map((n) => text(n))[0] ?? null, startQuantity };
  };
  assert.deepEqual([render("20").value, render("20").note], ["20", null], "au palier 20 : la fiche part de 20");
  assert.deepEqual([render("3").value, render("3").note], ["5", "Quantité remise au minimum de commande : 5."], "plus bas que le minimum : remontée, message habituel");
  for (const bad of ["abc", "1,5", "-2", "", "99999999"]) assert.deepEqual([render(bad).value, render(bad).note], ["5", null], `« ${bad} » ignorée`);
  assert.deepEqual([render(undefined).value, render(undefined).note], ["5", null], "sans paramètre : le minimum");
  const { startQuantity } = render(undefined);
  assert.deepEqual(startQuantity("0", 1), { raw: "1", note: null }, "jamais « 0 » (ce serait « accessoires seuls »)");
  assert.deepEqual(added, [], "aucun ajout implicite au panier");
  const page = readFileSync(new URL("../../app/famille/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /initialQuantity=\{typeof quantite === "string" \? quantite : undefined\}/, "la fiche lit « quantite » de l'adresse");
  // Le lien du studio (CATALOGUE, 01 C06) porte le même paramètre que la fiche lit.
  const studio = readFileSync(new URL("../../components/catalog/studio.tsx", import.meta.url), "utf8");
  assert.match(studio, /\/famille\/\$\{family\.slug\}\?article=\$\{encodeURIComponent\(item\.public_item_key\)\}\$\{quantity !== null \? `&quantite=\$\{quantity\}` : ""\}/);
});

test("R05 (EC, 13/12) : « ?quantite= » est lu une fois puis retiré de l'adresse, sans rechargement ; « ?article= » et les autres paramètres restent", () => {
  const effects = [];
  const h = hooks();
  const react = { ...h.react, useEffect(fn) { effects.push(fn); } };
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", {
    ...common(react),
    "@/components/product/price-grid": { PriceGrid: () => null },
    "@/components/product/variant-selector": { VariantSelector: function VariantSelector() { return null; } },
    "@/components/product/accessory-picker": { AccessoryPicker: function AccessoryPicker() { return null; }, firstTierPrice: () => null },
  });
  const replaced = [];
  const saved = globalThis.window;
  const urlEffect = (href) => {
    globalThis.window = { location: { href }, history: { state: null, replaceState: (_s, _t, url) => replaced.push(url) } };
    effects.length = 0;
    h.reset();
    const tree = FamilyBuyBox({
      familyName: "Banc inventé", familySlug: "banc-invente", schema: [], initialQuantity: "20",
      items: [{ public_item_key: "PI-1", variant_axes: {}, axes: [], image_sha256: null, rows: [tier(5, "10.00"), tier(20, "8.00")] }],
    });
    effects.filter((fn) => String(fn).includes("replaceState")).forEach((fn) => fn());
    return nodes(tree, (n) => n.type === "input" && n.props.id === "qty-banc-invente")[0].props.value;
  };
  try {
    assert.equal(urlEffect("https://site.test/famille/banc-invente?article=PI-1&quantite=20&tri=a"), "20", "la quantité transférée est lue");
    assert.deepEqual(replaced, ["/famille/banc-invente?article=PI-1&tri=a"], "retirée de l'adresse, « article » et le reste gardés");
    replaced.length = 0;
    urlEffect("https://site.test/famille/banc-invente?article=PI-1");
    assert.deepEqual(replaced, [], "adresse déjà propre : aucune réécriture");
  } finally {
    globalThis.window = saved;
  }
});

// Décision EC du 13/12 (storefront:297-298) : la page servie porte le grand prix du palier retenu par selectPrice au serveur pour la quantité affichée,
// avec data-rate-id et data-tier, qu'il y ait une grille ou non. Rendu serveur réel (React, sans effet ni aperçu).
test("storefront:297-298 (EC, 13/12) : rendu serveur — grand prix du palier serveur, data-rate-id et data-tier, sans grille pour un prix unique", () => {
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", common(React, {
    "@/components/product/variant-selector": { VariantSelector: () => null },
    "@/components/product/accessory-picker": { AccessoryPicker: () => null, firstTierPrice: () => null },
  }));
  const html = renderToStaticMarkup(React.createElement(FamilyBuyBox, {
    familyName: "Chaise inventée", familySlug: "chaise-inventee", schema: [],
    items: [{ public_item_key: "PI-00000001R", variant_axes: {}, axes: [], image_sha256: null, rows: [{ ...tier(1, "38.50"), rate_id: "R-SIMPLE-1" }] }],
  }));
  assert.match(html, /data-testid="product-price" data-rate-id="R-SIMPLE-1" data-tier="1"/, "même marqueur que storefront.test.mjs:297, sur le grand prix");
  assert.match(html, /38,50/);
  assert.doesNotMatch(html, /Prix selon la quantité/, "prix unique sans prix barré : pas de grille (02 §9.1)");
  const two = renderToStaticMarkup(React.createElement(FamilyBuyBox, {
    familyName: "Chaise inventée", familySlug: "chaise-inventee", schema: [], initialQuantity: "3",
    items: [{ public_item_key: "PI-00000001R", variant_axes: {}, axes: [], image_sha256: null, rows: [tier(1, "38.50"), tier(5, "30.00")] }],
  }));
  assert.doesNotMatch(two, /data-testid="product-price"/, "quantité affichée sans palier exact : aucun prix avant la réponse");
  // Grille affichée (deux paliers) : c'est elle qui porte le marqueur ; le grand prix montre le palier sans le répéter (EC, 13/12 : un seul marqueur par palier).
  const grid = renderToStaticMarkup(React.createElement(FamilyBuyBox, {
    familyName: "Chaise inventée", familySlug: "chaise-inventee", schema: [],
    items: [{ public_item_key: "PI-00000001R", variant_axes: {}, axes: [], image_sha256: null, rows: [tier(1, "38.50"), tier(5, "30.00")] }],
  }));
  assert.match(grid, /data-testid="product-price">38,50/);
  assert.deepEqual([...grid.matchAll(/data-rate-id="([^"]+)" data-tier="(\d+)"/g)].map((m) => [m[1], Number(m[2])]), [["r1", 1], ["r5", 5]], "un seul marqueur par palier, celui de la grille");
});

test("D3 (EC, 13/12) : dès qu'une réponse arrive elle fait foi ; une nouvelle demande n'affiche plus le palier serveur, même exact", async () => {
  const effects = [];
  const timers = [];
  const h = hooks();
  const react = { ...h.react, useEffect(fn) { effects.push(fn); } };
  const answer = { ...accepted("PI-1", 1, "38.50", "38.50"), selection: { ...accepted("PI-1", 1, "38.50", "38.50").selection, rate_id: "r1" } };
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", common(react, {
    "@/components/site/api": { previewCart: async () => ({ status: 200, json: { accepted: true, catalogue_sequence: 1, lines: [answer] } }) },
    "@/components/product/price-grid": { PriceGrid: () => null },
    "@/components/product/variant-selector": { VariantSelector: function VariantSelector() { return null; } },
    "@/components/product/accessory-picker": { AccessoryPicker: function AccessoryPicker() { return null; }, firstTierPrice: () => null },
  }));
  const props = { familyName: "Banc inventé", familySlug: "banc-invente", schema: [], items: [{ public_item_key: "PI-1", variant_axes: {}, axes: [], image_sha256: null, rows: [tier(1, "38.50"), tier(5, "30.00")] }] };
  let tree;
  const render = () => { h.reset(); effects.length = 0; tree = FamilyBuyBox(props); return tree; };
  const head = () => byTestId(tree, "product-price")[0];
  const ask = () => effects.find((fn) => String(fn).includes("previewCart"))();
  const savedTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => { timers.push(fn); return 0; };
  try {
    render();
    assert.match(text(head()), /38,50/, "avant toute réponse : le palier serveur de la quantité affichée");
    assert.equal(head().props["data-rate-id"], undefined, "grille affichée : c'est elle qui porte le marqueur");
    ask();
    render();
    assert.match(text(head()), /38,50/, "la première demande en cours le garde");
    await timers.shift()();
    props.items[0].rows.pop();
    render();
    assert.match(text(head()), /38,50/, "la réponse fait foi");
    assert.equal(head().props["data-rate-id"], "r1", "grille masquée (un seul prix) : le grand prix porte le marqueur de la réponse");
    assert.equal(head().props["data-tier"], 1, "data-tier : le palier qui porte le tarif de la réponse");
    props.items[0].rows.push(tier(5, "30.00"));
    h.setters[1]("5");
    render();
    ask();
    render();
    assert.equal(head(), undefined, "après une réponse, une nouvelle demande n'affiche aucun prix, même pour un palier exact (règles D3)");
  } finally {
    globalThis.setTimeout = savedTimeout;
  }
});

// Contrat lu par tests/ui/storefront.ui.mjs (EC, 13/12, test:ui du PC) : à 1, après la réponse, « qty-price » porte data-quote-state="line" et
// data-quote-quantity="1" et reste VIDE (masqué par empty:hidden, d'où l'attente « attached ») ; à 2 d'un lot sans base publiée (« UNQUALIFIED »),
// « Pour 2 × Lot de 11 : 220,00 € », sans « HT » (U19).
test("storefront.ui (EC, 13/12) : marqueur de réponse sur le sous-total vide à 1 ; « Pour 2 × Lot de 11 : 220,00 € » sans base publiée", async () => {
  const effects = [];
  const timers = [];
  const h = hooks();
  const react = { ...h.react, useEffect(fn) { effects.push(fn); } };
  let reply;
  const { FamilyBuyBox } = load("components/product/family-buy-box.tsx", common(react, {
    "@/components/site/api": { previewCart: async () => ({ status: 200, json: { accepted: true, catalogue_sequence: 1, lines: [reply] } }) },
    "@/components/product/price-grid": { PriceGrid: () => null },
    "@/components/product/variant-selector": { VariantSelector: function VariantSelector() { return null; } },
    "@/components/product/accessory-picker": { AccessoryPicker: function AccessoryPicker() { return null; }, firstTierPrice: () => null },
  }));
  const lot = { ...tier(1, "110.00"), tax_basis_or_status: "UNQUALIFIED" };
  const props = { familyName: "Gamme inventée", familySlug: "gamme-inventee", schema: [], items: [{ public_item_key: "PI-L11", variant_axes: { conditionnement: "Lot de 11" }, axes: [], image_sha256: null, rows: [lot] }] };
  const line = (quantity, total) => ({ ...accepted("PI-L11", quantity, "110.00", total), variant_axes: { conditionnement: "Lot de 11" }, selection: { rate_id: "r1", unit_amount: "110.00", currency: "EUR", tax_basis_or_status: "UNQUALIFIED", valid_until_utc: null } });
  let tree;
  const render = () => { h.reset(); effects.length = 0; tree = FamilyBuyBox(props); return tree; };
  const ask = async () => { effects.find((fn) => String(fn).includes("previewCart"))(); render(); await timers.shift()(); render(); };
  const region = () => byTestId(tree, "qty-price")[0];
  const flat = (s) => s.replace(/\s+/g, " ").trim();
  const savedTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => { timers.push(fn); return 0; };
  try {
    render();
    reply = line(1, "110.00");
    await ask();
    assert.equal(region().props["data-quote-state"], "line");
    assert.equal(region().props["data-quote-quantity"], 1);
    assert.equal(text(region()), "", "à 1 : rien dans la région (02 §9.1), elle est masquée : le test navigateur attend « attached »");
    assert.match(region().props.className, /\bempty:hidden\b/);
    h.setters[1]("2");
    render();
    reply = line(2, "220.00");
    await ask();
    assert.equal(region().props["data-quote-quantity"], 2);
    assert.equal(flat(text(region())), "Pour 2 × Lot de 11 : 220,00 €", "U19 : montant du serveur au centime, aucune base écrite pour « UNQUALIFIED »");
    assert.match(flat(text(byTestId(tree, "product-price")[0])), /^110,00 €Lot de 11$/);
  } finally {
    globalThis.setTimeout = savedTimeout;
  }
});
