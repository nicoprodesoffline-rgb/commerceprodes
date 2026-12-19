// Q18-032 / 038 / 048 : téléphone obligatoire sur devis, commande et contact, à l'écran et au serveur. Données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { load } from "./load-ts.mjs";

const { checkContact } = load("lib/site-requests/fields.ts");
const C = load("components/checkout/contact-fields.tsx");
const base = { name: "Alex Test", email: "achats@val-fictif.example" };

test("serveur : sans téléphone (absent, null, vide, blancs) la demande est refusée ; un numéro valide, même international, passe", () => {
  for (const phone of [undefined, null, "", "   "]) assert.deepEqual(checkContact({ ...base, phone }), { ok: false, rules: ["contact_phone"] }, JSON.stringify(phone));
  for (const phone of ["04 00 00 00 00", "+33 4 00 00 00 00", "04.00.00.00.00"]) assert.equal(checkContact({ ...base, phone }).ok, true, phone);
});

test("devis et commande : « Téléphone » marqué obligatoire, message clair près du champ", () => {
  const typed = { ...C.EMPTY_CONTACT, organisation_name: "Mairie inventée", contact_name: "Alex Test", email: "a@example.invalid" };
  assert.equal(C.validateContact(typed, null).phone, "Téléphone : champ obligatoire.");
  assert.equal(C.validateContact({ ...typed, phone: "  " }, null).phone, "Téléphone : champ obligatoire.");
  assert.match(C.validateContact({ ...typed, phone: "abc" }, null).phone, /6 à 20 chiffres/);
  assert.equal(C.validateContact({ ...typed, phone: "04 00 00 00 00" }, null).phone, undefined);
  const html = renderToStaticMarkup(React.createElement(C.ContactFields, { value: typed, onChange() {}, errors: C.validateContact(typed, null), showErrors: true }));
  assert.match(html, /<label for="f-phone"[^>]*>Téléphone<span aria-hidden="true"> \*<\/span><\/label>/);
  assert.match(html.match(/<input id="f-phone"[^>]*>/)[0], /required=""/);
  assert.match(html, /id="f-phone-err"[^>]*>Téléphone : champ obligatoire\./);
});

test("contact : « Téléphone » obligatoire à l'écran, avec son propre message quand il est vide", () => {
  const form = readFileSync(new URL("../../components/contact/message-form.tsx", import.meta.url), "utf8");
  assert.match(form, /field\("phone", "Téléphone", "tel", 20, "tel", true\)/);
  assert.match(form, /Téléphone : champ obligatoire\./);
});
