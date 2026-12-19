// Commande (V5, décision EC du 13/12) : « Nom » et « Prénom » séparés à l'écran, envoyés composés « Prénom Nom » dans le seul contact_name du contrat ; aucune civilité,
// aucun champ ajouté ; un nom déjà connu (carnet du compte) n'est jamais envoyé sans être visible ; Prénom facultatif. Aucun serveur ; données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "./load-ts.mjs";

const C = load("components/checkout/contact-fields.tsx");
const empty = { ...C.EMPTY_CONTACT };

test("Prénom puis Nom → contact_name « Prénom Nom » ; le corps envoyé ne porte que les champs du contrat", () => {
  let c = C.withNamePart(empty, "first_name", "Marie ");
  c = C.withNamePart(c, "last_name", " Durand");
  assert.equal(c.contact_name, "Marie Durand");
  assert.deepEqual(Object.keys(C.contactBody({ ...c, organisation_name: "Mairie inventée", email: "m@example.invalid" })).sort(), ["contact_name", "email", "organisation_name", "phone"]);
  assert.equal(C.contactBody(c).contact_name, "Marie Durand");
});

test("Nom seul (Prénom facultatif) : contact_name = Nom ; Prénom seul : « Nom : champ obligatoire. »", () => {
  const nom = C.withNamePart(empty, "last_name", "Durand");
  assert.equal(nom.contact_name, "Durand");
  assert.equal(C.validateContact({ ...nom, organisation_name: "O", email: "a@example.invalid" }, null).contact_name, undefined);
  const prenom = C.withNamePart(empty, "first_name", "Marie");
  assert.equal(C.validateContact({ ...prenom, organisation_name: "O", email: "a@example.invalid" }, null).contact_name, "Nom : champ obligatoire.");
});

test("nom pré-rempli par le carnet : visible dans « Nom », conservé quand on ajoute un prénom ; jamais envoyé caché", () => {
  const book = { ...empty, contact_name: "Marie Durand" };
  assert.equal(C.shownLastName(book), "Marie Durand");
  assert.equal(C.withNamePart(book, "first_name", "Marie").contact_name, "Marie Marie Durand", "ajout explicite du client, rien n'est perdu");
  const cleared = { ...empty, first_name: "", last_name: "", contact_name: "Marie Durand" };
  assert.equal(C.shownLastName(cleared), "Marie Durand", "champs vidés puis carnet arrivé : le nom envoyé est affiché");
});

test("rendu : en commande, « Nom » porte l'identifiant f-contact_name et « Prénom » est facultatif ; en devis, un seul champ comme la V5 ; aucune civilité", () => {
  const order = renderToStaticMarkup(React.createElement(C.ContactFields, { value: empty, onChange() {}, errors: {}, showErrors: false, splitName: true }));
  assert.match(order, /<label for="f-contact_name"[^>]*>Nom/);
  assert.match(order, /id="f-first_name"/);
  assert.match(order, /<label for="f-first_name"[^>]*>Prénom<\/label>/);
  assert.match(order, /<label for="f-phone"[^>]*>Téléphone<span aria-hidden="true"> \*<\/span><\/label>/);
  assert.doesNotMatch(order, /facultatif/i, "Q18-038 : mention retirée");
  assert.doesNotMatch(order, /<input[^>]*id="f-first_name"[^>]*required/, "le prénom reste facultatif");
  assert.doesNotMatch(order, /Civilit|M\.<|Mme/);
  const quote = renderToStaticMarkup(React.createElement(C.ContactFields, { value: empty, onChange() {}, errors: {}, showErrors: false }));
  assert.doesNotMatch(quote, /f-first_name/);
  assert.match(quote, /Nom du contact/);
});
