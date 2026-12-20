// V5 lot PRODUIT, 02 UX-C13 — page du comparateur par configuration, rendue sans serveur. Oracle de 02 : Banc Rivage PI-900101 q5 → 198,00 (990,00) ;
// PI-900102 q10 → 212,00 (2 120,00) ; Table Concorde q1 → 134,00 ; modifier une colonne laisse l'autre intacte. Familles et montants de fixture, inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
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
const expand = (node) => {
  if (!node || typeof node !== "object") return node;
  if (typeof node.type === "function") return expand(node.type(node.props));
  const children = node.props?.children;
  if (children === undefined) return node;
  return { ...node, props: { ...node.props, children: Array.isArray(children) ? children.map(expand) : expand(children) } };
};

const tier = (q, amount) => ({ tier_quantity: q, quantity_min: q, quantity_max: null, selected: true, error_codes: [], rate_id: `r${q}-${amount}`, unit_amount: amount, currency: "EUR", tax_basis_or_status: "HT" });
const item = (key, axes, rows) => ({ public_item_key: key, variant_axes: axes, axes: Object.entries(axes).filter(([, v]) => v !== "rv-none").map(([k, v]) => ({ label: k[0].toUpperCase() + k.slice(1), value: v })), image_sha256: null, own_image_sha256: null, rows });
const FAMILIES = [
  { slug: "banc-rivage", name: "Banc Rivage", image_sha256: null, opening_key: "PI-900101", delivery_delay: "3 semaines",
    schema: [{ axis: "type", label: "Type", values: ["Produit", "Accessoire"] }, { axis: "longueur", label: "Longueur", values: ["150", "200"] }, { axis: "accessoire", label: "Accessoire", values: ["Accoudoir"] }],
    items: [item("PI-900101", { type: "Produit", longueur: "150", accessoire: "rv-none" }, [tier(1, "220.00"), tier(5, "198.00")]), item("PI-900102", { type: "Produit", longueur: "200", accessoire: "rv-none" }, [tier(1, "240.00"), tier(10, "212.00")]),
      item("PI-900109", { type: "Accessoire", longueur: "rv-none", accessoire: "Accoudoir" }, [tier(1, "15.00")])] },
  { slug: "table-concorde", name: "Table Concorde", image_sha256: null, opening_key: "PI-900300", delivery_delay: null,
    schema: [{ axis: "plateau", label: "Plateau", values: ["Chêne"] }], items: [item("PI-900300", { plateau: "Chêne" }, [tier(1, "134.00")])] },
];
const accepted = (key, quantity, unit, total, axes = {}) => ({ public_item_key: key, variant_axes: axes, quantity, accepted: true, error_codes: [], superseded_by: null, selection: { rate_id: `r-${unit}`, unit_amount: unit, currency: "EUR", tax_basis_or_status: "HT", valid_until_utc: null }, line_total: total });

function view({ slots, configs = {} }) {
  const values = [], setters = [];
  let cursor = 0;
  const calls = { config: [], copy: [], remove: [] };
  const react = { ...React, useEffect() {}, useRef: (current) => ({ current }), useState(initial) {
    const index = cursor++;
    if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
    setters[index] = (next) => { values[index] = typeof next === "function" ? next(values[index]) : next; };
    return [values[index], setters[index]];
  } };
  const { CompareView, bestSlots } = load("components/site/selection-views.tsx", {
    react, "next/link": "a",
    "@/components/site/media-image": { MediaImage: () => null },
    "@/components/site/list-buttons": { CompareButton: () => null, WishlistButton: () => null },
    "@/components/cart/cart-provider": { MAX_QUANTITY: 1000000, CART_ADDED_EVENT: "e", useCart: () => ({ add() {} }) },
    "@/components/site/api": { previewCart() { assert.fail("aucune requête : les effets ne tournent pas dans ce test"); } },
    "@/components/site/use-families": { useFamilies: () => ({ status: "loading" }), useFamilyItems: () => ({ status: "ready", families: FAMILIES, missing: [] }) },
    "@/components/site/local-list": {
      KEYS: { compare: "c", wishlist: "w", recent: "r" }, LIMITS: { c: 4, w: 50, r: 12 },
      useLocalList: () => [...new Set(slots.map((s) => s.slug))], useCompareSlots: () => slots, useCompareConfigs: () => configs,
      setCompareConfig: (id, c) => calls.config.push([id, c]), copyCompareSlot: (slug, c) => calls.copy.push([slug, c]), removeCompareSlot: (id) => calls.remove.push(id),
      removeFromList() {}, clearList() {}, rememberRecent() {},
    },
  });
  let tree;
  const render = () => { cursor = 0; tree = expand(CompareView()); return tree; };
  render();
  const col = (id) => nodes(tree, (n) => n.props?.["data-testid"] === "compare-col" && n.props["data-slot"] === id)[0];
  return { render, col, calls, bestSlots, setQuotes: (q) => { setters[0](q); return render(); }, tree: () => tree };
}
const THREE = [{ id: "banc-rivage", slug: "banc-rivage" }, { id: "table-concorde", slug: "table-concorde" }, { id: "banc-rivage~1", slug: "banc-rivage" }];
const ORACLE = { "banc-rivage": { key: "PI-900101", qty: "5" }, "banc-rivage~1": { key: "PI-900102", qty: "10" } };
const quote = (key, quantity, line) => ({ state: "line", key, quantity, line });

test("UX-C13 oracle 02 : chaque colonne a SON prix serveur et SON total ; Banc Rivage q5 990,00, q10 2 120,00 ; Table Concorde q1 134,00", () => {
  const v = view({ slots: THREE, configs: ORACLE });
  assert.deepEqual(nodes(v.tree(), (n) => n.props?.["data-testid"] === "compare-col").map((n) => n.props["data-slot"]), ["banc-rivage", "table-concorde", "banc-rivage~1"]);
  for (const id of ["banc-rivage", "table-concorde", "banc-rivage~1"]) {
    assert.equal(text(byTestId(v.col(id), "compare-price")[0]), "Vérification…", "aucun prix avant la réponse du serveur");
    assert.equal(text(byTestId(v.col(id), "compare-total")[0]), "—");
  }
  v.setQuotes({
    "banc-rivage": quote("PI-900101", 5, accepted("PI-900101", 5, "198.00", "990.00")),
    "banc-rivage~1": quote("PI-900102", 10, accepted("PI-900102", 10, "212.00", "2120.00")),
    "table-concorde": quote("PI-900300", 1, accepted("PI-900300", 1, "134.00", "134.00")),
  });
  const cell = (id, testid) => text(byTestId(v.col(id), testid)[0]).replace(/\s/g, " ");
  assert.equal(cell("banc-rivage", "compare-price"), "198,00 € HT");
  assert.equal(cell("banc-rivage", "compare-total"), "990,00 € HT");
  assert.equal(cell("banc-rivage~1", "compare-price"), "212,00 € HT");
  assert.equal(cell("banc-rivage~1", "compare-total"), "2 120,00 € HT");
  assert.equal(cell("table-concorde", "compare-price"), "134,00 € HT");
  assert.equal(cell("table-concorde", "compare-total"), "134,00 € HT");
  assert.equal(cell("banc-rivage", "compare-ref"), "PI-900101".replace(/^PI-/, "PI-"), "la référence exacte de la colonne");
});

test("UX-C13 : modifier la 2e colonne du même produit n'écrit QUE sa configuration ; la quantité valide est gardée, sinon le minimum du modèle", () => {
  const v = view({ slots: THREE, configs: { "banc-rivage": { key: "PI-900101", qty: "5" }, "banc-rivage~1": { key: "PI-900101", qty: "4" } } });
  const select = byTestId(v.col("banc-rivage~1"), "compare-model")[0];
  assert.deepEqual(nodes(select, (n) => n.type === "option").map((o) => o.props.value), ["PI-900101", "PI-900102"], "seulement les articles principaux : jamais l'accessoire");
  select.props.onChange({ target: { value: "PI-900102" } });
  assert.deepEqual(v.calls.config, [["banc-rivage~1", { key: "PI-900102", qty: "4" }]], "la colonne 1 n'est pas touchée");
  const qty = byTestId(v.col("banc-rivage~1"), "compare-qty")[0];
  qty.props.onChange({ target: { value: "12" } });
  assert.deepEqual(v.calls.config.at(-1), ["banc-rivage~1", { key: "PI-900101", qty: "12" }]);
  assert.equal(byTestId(v.col("table-concorde"), "compare-model").length, 0, "un seul modèle : pas de faux choix");
});

test("UX-C13 : réponse périmée ignorée, quantité refusée signalée sans prix, sur devis et panne distincts", () => {
  const v = view({ slots: THREE, configs: { ...ORACLE, "table-concorde": { key: "PI-900300", qty: "1,5" } } });
  v.setQuotes({
    "banc-rivage": quote("PI-900101", 4, accepted("PI-900101", 4, "220.00", "880.00")),
    "banc-rivage~1": { state: "failed", key: "PI-900102", quantity: 10 },
  });
  assert.equal(text(byTestId(v.col("banc-rivage"), "compare-price")[0]), "Vérification…", "réponse pour 4 alors que la colonne demande 5 : ignorée");
  assert.equal(text(byTestId(v.col("banc-rivage~1"), "compare-price")[0]), "Non vérifiable");
  assert.equal(text(byTestId(v.col("table-concorde"), "compare-price")[0]), "—");
  assert.equal(byTestId(v.col("table-concorde"), "compare-qty")[0].props["aria-invalid"], true);
  assert.match(text(v.col("table-concorde")), /entière/);
  v.setQuotes({ "banc-rivage": quote("PI-900101", 5, { ...accepted("PI-900101", 5, "0.01", null), accepted: false, selection: null, error_codes: ["QUOTE_ONLY"] }) });
  assert.equal(text(byTestId(v.col("banc-rivage"), "compare-price")[0]), "Sur devis");
  assert.doesNotMatch(text(v.col("banc-rivage")), /0,01/);
});

test("UX-C13 (EC 13/12) : « Meilleur prix » seulement entre configurations chiffrées au même conditionnement ; sinon aucune marque et la page le dit", () => {
  const v = view({ slots: THREE, configs: ORACLE });
  v.setQuotes({
    "banc-rivage": quote("PI-900101", 5, accepted("PI-900101", 5, "198.00", "990.00")),
    "banc-rivage~1": quote("PI-900102", 10, accepted("PI-900102", 10, "212.00", "2120.00")),
  });
  assert.equal(byTestId(v.col("banc-rivage"), "compare-best").length, 1);
  assert.equal(byTestId(v.col("banc-rivage~1"), "compare-best").length, 0);
  const line = (unit) => accepted("PI-X", 1, unit, unit);
  assert.deepEqual([...v.bestSlots([{ id: "a", pack: null, line: line("10.00") }, { id: "b", pack: null, line: line("10.00") }, { id: "c", pack: null, line: line("12.00") }]).best], ["a", "b"], "ex æquo : tous marqués");
  const mixed = v.bestSlots([{ id: "a", pack: "à l'unité", line: line("10.00") }, { id: "b", pack: "Lot de 10", line: line("80.00") }]);
  assert.deepEqual([...mixed.best], []);
  assert.equal(mixed.mixed, true);
  assert.deepEqual([...v.bestSlots([{ id: "a", pack: null, line: line("10.00") }, { id: "b", pack: null, line: null }]).best], [], "un seul prix : rien à comparer");
});

test("UX-C13 : « Comparer une autre variante » tant qu'il reste une place et seulement s'il y a plusieurs modèles ; « Retirer » vise SA colonne ; « Voir la fiche » garde la référence", () => {
  let v = view({ slots: THREE, configs: ORACLE });
  assert.equal(byTestId(v.col("banc-rivage"), "compare-copy").length, 1);
  assert.equal(byTestId(v.col("table-concorde"), "compare-copy").length, 0, "un seul modèle");
  byTestId(v.col("banc-rivage~1"), "compare-copy")[0].props.onClick();
  assert.deepEqual(v.calls.copy, [["banc-rivage", { key: "PI-900102", qty: "10" }]], "la copie part de la configuration de sa colonne");
  byTestId(v.col("banc-rivage~1"), "compare-remove")[0].props.onClick();
  assert.deepEqual(v.calls.remove, ["banc-rivage~1"]);
  const link = nodes(v.col("banc-rivage~1"), (n) => typeof n.props?.href === "string" && text(n) === "Voir la fiche →")[0];
  assert.equal(link.props.href, "/famille/banc-rivage?article=PI-900102");
  v = view({ slots: [...THREE, { id: "banc-rivage~2", slug: "banc-rivage" }], configs: ORACLE });
  assert.equal(byTestId(v.tree(), "compare-copy").length, 0, "4 configurations : plus de copie");
});

test("UX-C13 : la barre compte les configurations (jamais « 3 produits » pour 2 produits dont une variante en plus), CTA couleur marque", () => {
  const bar = (slots) => {
    const { CompareBar } = load("components/site/compare-bar.tsx", {
      "next/link": "a",
      "@/components/site/local-list": { KEYS: { compare: "c" }, LIMITS: { c: 4 }, clearList() {}, useCompareSlots: () => slots, removeCompareSlot() {} },
      "@/components/site/use-families": { useFamilies: () => ({ status: "loading" }) },
      "@/components/site/media-image": { MediaImage: () => null },
    });
    return CompareBar();
  };
  let tree = bar(THREE);
  assert.equal(text(nodes(tree, (n) => n.props?.role === "status")[0]), "3 configurations à comparer (2 produits)");
  const cta = nodes(tree, (n) => n.props?.href === "/comparer")[0];
  assert.equal(text(cta), "Comparer (3)");
  assert.match(cta.props.className, /bg-brand/);
  tree = bar(THREE.slice(0, 2));
  assert.equal(text(nodes(tree, (n) => n.props?.role === "status")[0]), "2 produits à comparer");
  tree = bar([...THREE, { id: "banc-rivage~2", slug: "banc-rivage" }]);
  assert.match(text(nodes(tree, (n) => n.props?.role === "status")[0]), /maximum atteint/);
  assert.equal(bar([]), null);
});

test("Z (SOURCES) : sans axe de conditionnement, c'est l'unité — comparable à « à l'unité » ; un lot reste non comparable", () => {
  const v = view({ slots: THREE, configs: ORACLE });
  const line = (unit) => accepted("PI-X", 1, unit, unit);
  const unit = v.bestSlots([{ id: "a", pack: null, line: line("10.00") }, { id: "b", pack: "à l'unité", line: line("12.00") }]);
  assert.deepEqual([...unit.best], ["a"]);
  assert.equal(unit.mixed, false);
  const lot = v.bestSlots([{ id: "a", pack: null, line: line("10.00") }, { id: "b", pack: "Lot de 10", line: line("80.00") }]);
  assert.deepEqual([...lot.best], []);
  assert.equal(lot.mixed, true);
});

test("AA (SOURCES, 02 UX-C09) : un prix en échec propose « Réessayer » dans SA colonne ; le clic relance cette colonne seulement", () => {
  const v = view({ slots: THREE, configs: ORACLE });
  v.setQuotes({ "banc-rivage~1": { state: "failed", key: "PI-900102", quantity: 10 }, "banc-rivage": quote("PI-900101", 5, accepted("PI-900101", 5, "198.00", "990.00")) });
  assert.equal(byTestId(v.col("banc-rivage"), "compare-retry").length, 0, "pas de relance quand le prix est là");
  const retry = byTestId(v.col("banc-rivage~1"), "compare-retry")[0];
  assert.equal(text(retry), "Réessayer");
  retry.props.onClick();
  v.render();
  assert.equal(text(byTestId(v.col("banc-rivage~1"), "compare-price")[0]), "Vérification…", "la colonne repart en vérification");
  assert.equal(text(byTestId(v.col("banc-rivage"), "compare-price")[0]).replace(/\s/g, " "), "198,00 € HT", "l'autre colonne garde son prix");
});

test("B16 (décision de l'Owner du 13/12) : caractéristiques publiques alignées par libellé entre colonnes, tiret si absente", () => {
  const withSpecs = FAMILIES.map((f) => ({ ...f, items: f.items.map((i) => ({ ...i, characteristics: i.public_item_key === "PI-900101" ? [{ label: "Matière", value: "Pin" }, { label: "Assise", value: "Lattes" }] : i.public_item_key === "PI-900300" ? [{ label: "Matière", value: "Chêne" }] : [] })) }));
  FAMILIES.splice(0, FAMILIES.length, ...withSpecs);
  const v = view({ slots: THREE, configs: ORACLE });
  const rows = (id) => byTestId(v.col(id), "compare-spec").map((n) => text(n));
  assert.deepEqual(rows("banc-rivage"), ["MatièrePin", "AssiseLattes"]);
  assert.deepEqual(rows("table-concorde"), ["MatièreChêne", "Assise—"], "même lignes, tiret si absente");
  assert.deepEqual(rows("banc-rivage~1"), ["Matière—", "Assise—"]);
  assert.equal(v.col("banc-rivage").props.style.gridRow, "span 11", "8 lignes fixes + 2 caractéristiques + délai : sous-grille alignée");
});

test("UX-C13 (finition V5) : une miniature par configuration, image de la famille relue au serveur, « × » qui retire CETTE configuration seulement", () => {
  const removed = [], asked = [];
  const bar = (slots, state) => {
    const { CompareBar } = load("components/site/compare-bar.tsx", {
      "next/link": "a",
      "@/components/site/local-list": { KEYS: { compare: "c" }, LIMITS: { c: 4 }, clearList() {}, useCompareSlots: () => slots, removeCompareSlot: (id) => removed.push(id) },
      "@/components/site/use-families": { useFamilies: (slugs) => { asked.push(slugs); return state; } },
      "@/components/site/media-image": { MediaImage: function MediaImage() { return null; } },
    });
    return CompareBar();
  };
  const ready = { status: "ready", missing: [], families: [{ slug: "banc-rivage", name: "Banc Rivage", imageSha: "a".repeat(64) }, { slug: "table-concorde", name: "Table Concorde", imageSha: null }] };
  let tree = bar(THREE, ready);
  assert.deepEqual(asked.at(-1), ["banc-rivage", "table-concorde"], "une lecture par famille, pas par copie");
  const minis = byTestId(tree, "compare-mini");
  assert.deepEqual(minis.map((m) => m.props["data-slot"]), THREE.map((s) => s.id), "une miniature par configuration, dans l'ordre des colonnes");
  const image = (m) => nodes(m, (n) => typeof n.type === "function" && n.type.name === "MediaImage")[0].props;
  assert.equal(image(minis[0]).sha256, "a".repeat(64));
  assert.equal(image(minis[1]).sha256, null, "sans image publiée : case neutre");
  const remove = (m) => nodes(m, (n) => n.type === "button")[0];
  assert.deepEqual(minis.map((m) => remove(m).props["aria-label"]), ["Retirer Banc Rivage (configuration 1) du comparateur", "Retirer Table Concorde du comparateur", "Retirer Banc Rivage (configuration 2) du comparateur"]);
  remove(minis[2]).props.onClick();
  assert.deepEqual(removed, ["banc-rivage~1"], "le × retire cette configuration, pas la famille entière");
  // Familles pas encore relues (ou lecture en panne) : les miniatures restent, neutres, avec un libellé sans adresse technique.
  tree = bar(THREE.slice(0, 1), { status: "unavailable" });
  const mini = byTestId(tree, "compare-mini")[0];
  assert.equal(image(mini).sha256, null);
  assert.equal(remove(mini).props["aria-label"], "Retirer ce produit du comparateur");
});

// P1 (course V5 du PC, 13/12) : à 390 px avec 2 familles, la page entière défilait en largeur. Règle d'EC : seul le tableau défile, dans son cadre ; la page jamais.
test("P1 /comparer à 390 px : le tableau défile dans son cadre (positionné, contenu en largeur, borné) ; la vue et la page ne grandissent jamais", () => {
  const v = view({ slots: THREE.slice(0, 2), configs: {} });
  const classes = (testid) => (nodes(v.tree(), (n) => n.props?.["data-testid"] === testid)[0]?.props.className ?? "").split(/\s+/);
  const scroll = classes("compare-scroll");
  for (const c of ["overflow-x-auto", "relative", "min-w-0", "max-w-full", "[contain:inline-size]"]) assert.ok(scroll.includes(c), `cadre de défilement : ${c}`);
  // `relative` : un élément absolu des colonnes (texte masqué de « Retirer ») a son bloc de référence DANS le cadre, qui le découpe ; sans lui, il élargissait la page.
  assert.ok(nodes(v.tree(), (n) => n.props?.["data-testid"] === "compare-scroll")[0] && classes("compare-view").includes("min-w-0"), "la vue ne prend pas la largeur de son contenu");
  const page = readFileSync(new URL("../../app/comparer/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<div className="min-w-0 space-y-4">/, "la page non plus");
});
