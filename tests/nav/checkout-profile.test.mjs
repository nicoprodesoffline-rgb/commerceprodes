// Profils de commande V5 (03 UX-C18) et décision de l'Owner du 13/12 : Particulier → « Nom ou organisation », visible, obligatoire, envoyé dans organisation_name ;
// rien rempli à sa place ; profil jamais envoyé ; références d'organisation masquées et non envoyées pour un particulier. NON LANCÉ pendant la pause machine.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
function load(file, stubs) {
  const cache = new Map();
  function read(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    const localRequire = (name) => {
      if (name in stubs) return stubs[name];
      if (name.startsWith("@/") || name.startsWith(".")) {
        const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(filename), name);
        const found = [`${base}.ts`, `${base}.tsx`, base].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
        if (found && found.endsWith(".json")) return JSON.parse(fs.readFileSync(found, "utf8"));
        if (!found) throw new Error(`module introuvable : ${name}`);
        return read(found);
      }
      return require(name);
    };
    new Function("require", "module", "exports", code)(localRequire, module, module.exports);
    return module.exports;
  }
  return read(path.join(root, file));
}
function nodes(tree, predicate) {
  const found = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props?.children, visit);
  })(tree);
  return found;
}
const byTestId = (tree, id) => nodes(tree, (n) => n.props?.["data-testid"] === id);
const text = (node) => {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return React.Children.toArray(node.props?.children).map(text).join("");
};
function hooks() {
  const values = [];
  let cursor = 0;
  const react = { ...React, useEffect() {}, useMemo: (f) => f(), useCallback: (f) => f, useRef: (current) => { const i = cursor++; if (!(i in values)) values[i] = { current }; return values[i]; }, useState(initial) {
    const i = cursor++;
    if (!(i in values)) values[i] = typeof initial === "function" ? initial() : initial;
    return [values[i], (next) => { values[i] = typeof next === "function" ? next(values[i]) : next; }];
  } };
  return { react, reset: () => { cursor = 0; } };
}
const LINE = { public_item_key: "PI-00000000A", variant_axes: { coloris: "rouge" }, quantity: 1, family_name: "Banc inventé", family_slug: "banc-invente", axes: [] };
const SHOP = { ready: true, sequence: 3, tax_rate: "20.00", privacy: { version: "p1", text: "Avis inventé." }, cgv_version: "c1", delivery: { label: "Livraison sur rendez-vous", amount_ht: "45.00" },
  payment: { cheque: { label: "Chèque", instructions: "x" }, virement: { label: "Virement", instructions: "x" }, mandat_administratif: { label: "Mandat", instructions: "x" } } };

function order() {
  const h = hooks();
  const seen = { contactProps: null, address: null, sent: [] };
  const real = load("components/cart/use-cart-preview.ts", { "@/components/cart/cart-provider": { useCart() {} }, "@/components/site/api": { previewCart() {} } });
  const realContact = load("components/checkout/contact-fields.tsx", {});
  const mod = load("components/checkout/checkout-flow.tsx", {
    react: h.react, "next/link": "a",
    "@/components/cart/cart-provider": { useCart: () => ({ ready: true, lines: [LINE], ackSequence: 9, acknowledge() {}, clear() {} }) },
    "@/components/cart/use-cart-preview": { quoteAllowed: real.quoteAllowed, usePreview: (lines) => ({ state: { kind: "ready", preview: { persistence: "NONE", catalogue_sequence: 9, instant_utc: "x", accepted: true, outcome: "SELECTED", error_codes: [], currency: "EUR", total_amount: "100.00",
      lines: lines.map((l) => ({ public_item_key: l.public_item_key, variant_axes: l.variant_axes, quantity: l.quantity, accepted: true, error_codes: [], superseded_by: {}, selection: { rate_id: "r1", unit_amount: "100.00", currency: "EUR", tax_basis_or_status: "HT", valid_until_utc: null }, line_total: "100.00" })) } }, lines, stale: false, refresh() {} }) },
    "@/components/cart/cart-summary": { CartLines: () => null, PreviewProblem: () => null, StaleBanner: () => null },
    "@/components/checkout/contact-fields": { ...realContact, ContactFields: (p) => { seen.contactProps = p; return null; }, ErrorSummary: () => null },
    "@/components/checkout/address-fields": { EMPTY_ADDRESS: { name: "", line1: "", line2: "", postal_code: "", city: "" }, AddressFields: (p) => { if (p.prefix === "delivery") seen.address = p; return null; } },
    "@/components/checkout/use-commerce": { useCommerce: () => ({ state: { kind: "ready", commerce: SHOP }, needsReconfirm: false, acknowledge() {}, refresh() {} }) },
    "@/components/checkout/account-book-prefill": { BookPicker: () => null, useAccountBook: () => null },
    "@/components/checkout/result-panel": { ResultPanel: () => null },
    "@/components/checkout/submit": { RECONFIRM: new Set(), Submitter: class { send(p, r, e) { seen.sent.push({ p, r, e }); return Promise.resolve({ kind: "network" }); } } },
  });
  const render = () => { h.reset(); const t = mod.CheckoutFlow({ mode: "order" }); nodes(t, (n) => typeof n.type === "function").forEach((n) => n.type(n.props)); return t; };
  return { render, seen };
}
const profileButton = (t, label) => nodes(t, (n) => n.type === "button" && n.props["aria-pressed"] !== undefined && text(n) === label)[0];

test("trois profils exclusifs, Entreprise par défaut ; Particulier → aucun champ d'organisation (Q18-038) ; références d'organisation masquées", () => {
  const o = order();
  let t = o.render();
  assert.equal(profileButton(t, "Entreprise").props["aria-pressed"], true);
  assert.equal(profileButton(t, "Particulier").props["aria-pressed"], false);
  assert.equal(o.seen.contactProps.organisation.label, "Organisation");
  assert.match(text(t), /Références de votre organisation/);
  o.seen.contactProps.onChange({ ...o.seen.contactProps.value, contact_name: "Marie Durand" });
  profileButton(o.render(), "Particulier").props.onClick();
  t = o.render();
  assert.equal(profileButton(t, "Particulier").props["aria-pressed"], true);
  assert.equal(o.seen.contactProps.organisation, null, "Q18-038 : champ retiré pour un particulier");
  assert.equal(o.seen.address.nameLabel, "Nom du destinataire", "Q18-038 : le champ reste, sous un libellé de particulier");
  assert.equal(o.seen.contactProps.value.organisation_name, "", "aucune recopie du nom");
  assert.equal(o.seen.contactProps.value.contact_name, "Marie Durand", "le changement de profil garde les champs communs");
  assert.doesNotMatch(text(t), /Références de votre organisation/);
});

test("Particulier : envoi sans organisation (Q18-038) : organisation_name null, même après une saisie sous un autre profil ; profil envoyé comme code customer_type", async () => {
  const o = order();
  o.render();
  profileButton(o.render(), "Particulier").props.onClick();
  let t = o.render();
  const set = (patch) => { o.seen.contactProps.onChange({ ...o.seen.contactProps.value, ...patch }); t = o.render(); };
  set({ organisation_name: "Saisie avant de changer de profil" });
  set({ contact_name: "Marie Durand", email: "m@example.invalid", phone: "04 00 00 00 00" });
  o.seen.address.onChange({ name: "Marie Durand", line1: "1 rue Inventée", line2: "", postal_code: "00000", city: "Ville-Inventée" });
  t = o.render();
  nodes(t, (n) => n.type === "input" && n.props.name === "payment_method" && n.props.value === "cheque")[0].props.onChange();
  t = o.render();
  nodes(t, (n) => n.type === "input" && n.props.id === "f-terms")[0].props.onChange({ target: { checked: true } });
  t = o.render();
  assert.equal(o.seen.contactProps.errors.organisation_name, undefined, "aucune erreur sur un champ absent");
  await nodes(t, (n) => n.type === "form")[0].props.onSubmit({ preventDefault() {} });
  assert.equal(o.seen.sent.length, 1);
  const { r, e } = o.seen.sent[0];
  assert.equal(r.contact.organisation_name, null, "null tel quel, aucun remplissage");
  assert.deepEqual(e.customer_refs, { siret: "", order_number: "", service_code: "" });
  assert.doesNotMatch(JSON.stringify({ r, e }), /Particulier|Entreprise|Collectivit/, "jamais le libellé d'écran du profil");
  assert.equal(e.customer_type, "particulier", "le profil part comme code, contrôlé par le serveur, non enregistré");
});

// Garde demandée par EC (recette PC du 14/12, écart (a)) : quel que soit le profil choisi, le flux rend la grille V5 (.checkout-layout) avec le récapitulatif
// et le formulaire comme enfants directs ; la page enveloppe ce flux dans .tx (test « .tx autour du flux » de transaction-matin).
test("profil choisi (Entreprise, Particulier, Collectivité) : la grille .checkout-layout garde le récapitulatif et le formulaire comme enfants directs", () => {
  const o = order();
  for (const label of ["Entreprise", "Particulier", "Collectivité"]) {
    profileButton(o.render(), label).props.onClick();
    const t = o.render();
    assert.equal(profileButton(t, label).props["aria-pressed"], true, label);
    const grids = nodes(t, (n) => n.props?.className === "checkout-layout");
    assert.equal(grids.length, 1, `${label} : une seule grille`);
    const children = React.Children.toArray(grids[0].props.children).map((c) => c.props?.className ?? "");
    assert.ok(children.some((c) => /\bcheckout-summary\b/.test(c)) && children.some((c) => /\bcheckout-main\b/.test(c)), `${label} : ${children.join(" | ")}`);
  }
});

// Décision Owner (#130) : « SIRET obligatoire, TVA facultative » pour une collectivité. L'écran envoie le profil choisi (extras.customer_type, lu par le
// serveur, non enregistré) ; le SIRET est marqué obligatoire et contrôlé près du champ pour une collectivité seulement. Valeurs inventées.
function filled(profile) {
  const o = order();
  o.render();
  profileButton(o.render(), profile).props.onClick();
  let t = o.render();
  o.seen.contactProps.onChange({ ...o.seen.contactProps.value, organisation_name: "Mairie inventée", contact_name: "Contact inventé", email: "c@example.invalid", phone: "04 00 00 00 00" });
  o.seen.address.onChange({ name: "Services techniques", line1: "1 rue Inventée", line2: "", postal_code: "00000", city: "Ville-Inventée" });
  t = o.render();
  const method = profile === "Collectivité" ? "mandat_administratif" : "virement";   // Q18-045 : une collectivité n'a que le mandat (OK EC)
  nodes(t, (n) => n.type === "input" && n.props.name === "payment_method" && n.props.value === method)[0].props.onChange();
  t = o.render();
  nodes(t, (n) => n.type === "input" && n.props.id === "f-terms")[0].props.onChange({ target: { checked: true } });
  return o;
}
const siretInput = (t) => nodes(t, (n) => n.type === "input" && n.props.id === "f-siret")[0];
const submitForm = async (t) => nodes(t, (n) => n.type === "form")[0].props.onSubmit({ preventDefault() {} });

test("Collectivité : SIRET marqué obligatoire ; vide → refus près du champ, rien envoyé ; rempli → envoyé avec customer_type « collectivite »", async () => {
  const o = filled("Collectivité");
  let t = o.render();
  assert.match(text(t), /SIRET \(14 chiffres, obligatoire\)/);
  assert.equal(siretInput(t).props.required, true);
  await submitForm(t);
  t = o.render();
  assert.equal(o.seen.sent.length, 0, "refusé avant l'envoi");
  assert.match(text(t), /SIRET : obligatoire pour une collectivité \(14 chiffres\)\./);
  assert.equal(siretInput(t).props["aria-invalid"], true);
  siretInput(t).props.onChange({ target: { value: "123 456 789 00012" } });
  t = o.render();
  await submitForm(t);
  assert.equal(o.seen.sent.length, 1);
  assert.equal(o.seen.sent[0].e.customer_type, "collectivite");
  assert.equal(o.seen.sent[0].e.customer_refs.siret, "123 456 789 00012");
});

test("Entreprise : SIRET facultatif (vide accepté), envoyé avec customer_type « entreprise » ; Particulier : « particulier »", async () => {
  const e = filled("Entreprise");
  let t = e.render();
  assert.doesNotMatch(text(t), /obligatoire\)/);
  assert.notEqual(siretInput(t).props.required, true);
  await submitForm(t);
  assert.equal(e.seen.sent.length, 1);
  assert.equal(e.seen.sent[0].e.customer_type, "entreprise");
  const p = filled("Particulier");
  t = p.render();
  await submitForm(t);
  assert.equal(p.seen.sent.length, 1);
  assert.equal(p.seen.sent[0].e.customer_type, "particulier");
});

test("message SIRET relié au champ par aria-describedby (revue QA, lot SIRET)", async () => {
  const o = filled("Collectivité");
  let t = o.render();
  await submitForm(t);
  t = o.render();
  const input = siretInput(t);
  const id = input.props["aria-describedby"];
  assert.ok(id, "aria-describedby posé");
  const message = nodes(t, (n) => n.props?.id === id)[0];
  assert.ok(message, "l'élément décrit existe");
  assert.match(text(message), /SIRET : obligatoire pour une collectivité/);
});

test("Q18-039 : le mandat administratif n'est pas proposé à un particulier ; choisi avant de passer en particulier, il n'est pas envoyé", async () => {
  const o = order();
  o.render();
  const offered = (t) => nodes(t, (n) => n.type === "input" && n.props.name === "payment_method");
  offered(o.render()).find((n) => n.props.value === "mandat_administratif").props.onChange();
  assert.equal(offered(o.render()).find((n) => n.props.value === "mandat_administratif").props.checked, true);
  profileButton(o.render(), "Particulier").props.onClick();
  let t = o.render();
  assert.deepEqual(offered(t).map((n) => n.props.value), ["cheque", "virement"]);
  assert.equal(offered(t).some((n) => n.props.checked), false);
  assert.doesNotMatch(text(t), /Marche à suivre/);
  o.seen.contactProps.onChange({ ...o.seen.contactProps.value, organisation_name: "Personne inventée", contact_name: "Personne inventée", email: "c@example.invalid", phone: "04 00 00 00 00" });
  o.seen.address.onChange({ name: "Personne inventée", line1: "1 rue Inventée", line2: "", postal_code: "00000", city: "Ville-Inventée" });
  t = o.render();
  nodes(t, (n) => n.type === "input" && n.props.id === "f-terms")[0].props.onChange({ target: { checked: true } });
  await nodes(o.render(), (n) => n.type === "form")[0].props.onSubmit({ preventDefault() {} });
  assert.equal(o.seen.sent.length, 0, "aucun règlement choisi : rien d'envoyé");
  profileButton(o.render(), "Entreprise").props.onClick();
  assert.equal(offered(o.render()).length, 3);
});

test("Q18-045 : une collectivité ne voit que le mandat administratif et l'action finale « Recevoir mon devis à signer » ; une entreprise garde les trois moyens et « Confirmer la commande »", () => {
  const o = order();
  o.render();
  const offered = (t) => nodes(t, (n) => n.type === "input" && n.props.name === "payment_method").map((n) => n.props.value);
  const action = (t) => text(byTestId(t, "submit")[0]);
  let t = o.render();
  assert.deepEqual(offered(t), ["cheque", "virement", "mandat_administratif"]);
  assert.equal(action(t), "Confirmer la commande");
  profileButton(o.render(), "Collectivité").props.onClick();
  t = o.render();
  assert.deepEqual(offered(t), ["mandat_administratif"]);
  assert.equal(action(t), "Recevoir mon devis à signer");
  assert.doesNotMatch(action(t), /Payer/);
});

test("Q18-045 : un virement choisi en entreprise n'est pas envoyé après le passage en collectivité", async () => {
  const o = order();
  o.render();
  nodes(o.render(), (n) => n.type === "input" && n.props.name === "payment_method" && n.props.value === "virement")[0].props.onChange();
  profileButton(o.render(), "Collectivité").props.onClick();
  let t = o.render();
  // Fin de lot (P3) : le mandat, seul moyen d'une collectivité, est coché d'avance ; le virement choisi avant ne l'est plus.
  assert.deepEqual(nodes(t, (n) => n.type === "input" && n.props.name === "payment_method").map((n) => [n.props.value, n.props.checked]), [["mandat_administratif", true]]);
  o.seen.contactProps.onChange({ ...o.seen.contactProps.value, organisation_name: "Mairie inventée", contact_name: "Contact inventé", email: "c@example.invalid", phone: "04 00 00 00 00" });
  o.seen.address.onChange({ name: "Services techniques", line1: "1 rue Inventée", line2: "", postal_code: "00000", city: "Ville-Inventée" });
  t = o.render();
  nodes(t, (n) => n.type === "input" && n.props.id === "f-siret")[0].props.onChange({ target: { value: "123 456 789 00012" } });
  t = o.render();
  nodes(t, (n) => n.type === "input" && n.props.id === "f-terms")[0].props.onChange({ target: { checked: true } });
  await nodes(o.render(), (n) => n.type === "form")[0].props.onSubmit({ preventDefault() {} });
  assert.equal(o.seen.sent.length, 1);
  assert.equal(o.seen.sent[0].e.payment_method, "mandat_administratif", "le virement choisi en entreprise n'est pas envoyé");
});

// Q18-045, fin de lot (P2 et P3 de QA, décision EC option 1) : pour une collectivité, la confirmation affiche l'état « Devis à signer » (fiche,
// mot pour mot) au lieu de « nous vous recontactons pour la confirmer » ; jamais « confirmée » ni « validée ». Le reçu consulté plus tard ne change pas
// (le type de client n'est pas enregistré). Le mandat, seul moyen d'une collectivité, est coché d'avance.
const receivedOrder = { kind: "received", durable: true, ref: "CR-x", token: null, replay: false, objectKind: "order", number: "CMD-2026-000001", delivery: null, payment: { method: "mandat_administratif", instructions: "x" }, amounts: null, receipt: null };

test("Q18-045 : confirmation d'une collectivité → état « Devis à signer », sans « pour la confirmer » ni « confirmée/validée » ; sinon le texte d'avant", () => {
  const h = hooks();
  const { ResultPanel } = load("components/checkout/result-panel.tsx", { react: h.react, "next/link": "a" });
  globalThis.window ??= { location: { origin: "http://x" } };
  h.reset();
  const devis = text(ResultPanel({ outcome: receivedOrder, devisASigner: true }));
  assert.match(devis, /Devis à signer/);
  assert.doesNotMatch(devis, /pour la confirmer|confirmée|validée/);
  h.reset();
  const avant = text(ResultPanel({ outcome: receivedOrder }));
  assert.match(avant, /Commande enregistrée ; nous vous recontactons pour la confirmer\./);
  assert.doesNotMatch(avant, /Devis à signer/);
});

test("Q18-045 : collectivité → le mandat est coché d'avance et sa marche à suivre affichée ; entreprise → rien de coché ; le panneau reçoit devisASigner pour la seule collectivité", async () => {
  const o = order();
  o.render();
  const radios = (t) => nodes(t, (n) => n.type === "input" && n.props.name === "payment_method");
  let t = o.render();
  assert.equal(radios(t).some((n) => n.props.checked), false, "entreprise : aucun moyen coché d'avance");
  profileButton(o.render(), "Collectivité").props.onClick();
  t = o.render();
  assert.deepEqual(radios(t).map((n) => [n.props.value, n.props.checked]), [["mandat_administratif", true]]);
  assert.match(text(t), /Marche à suivre : Mandat/);
  const panelProps = async (profile) => {
    const f = filled(profile);
    let r = f.render();
    if (profile === "Collectivité") { nodes(r, (n) => n.type === "input" && n.props.id === "f-siret")[0].props.onChange({ target: { value: "123 456 789 00012" } }); r = f.render(); }
    await nodes(r, (n) => n.type === "form")[0].props.onSubmit({ preventDefault() {} });
    r = f.render();
    return nodes(r, (n) => n.props && "outcome" in n.props && n.props.outcome !== null)[0]?.props;
  };
  assert.equal((await panelProps("Collectivité"))?.devisASigner, true);
  assert.notEqual((await panelProps("Entreprise"))?.devisASigner, true);
});
