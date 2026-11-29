// Cercle C, étape 7 (EC, 29/11) : le document `site_commerce.v2` (docs/site_commerce_v2.md, copie à l'octet de la Factory) porte les textes
// des messages du compte. Le site accepte v1 et v2 ; l'accusé reprend la version reçue. Textes inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { load } from "./load-ts.mjs";

const { validateCommerce, documentDigest } = load("lib/site-commerce/document.ts");
const { decideCommerce, verifyAck } = load("lib/site-commerce/activation.ts");
const { canonicalBytes } = load("c0/ts/src/jsonc.ts");

const keyring = { keys: [{ key_id: "ack-1", scope: "activation_ack", status: "ACTIVE", secret_utf8: "a".repeat(40) }] };
const NOW = "2026-11-29T10:00:00Z";
const caseDir = new URL("../../lib/site-commerce/fixtures/site_commerce_v2/", import.meta.url);
const contract = new URL("../../docs/site_commerce_v2.md", import.meta.url);
const sha = (url) => createHash("sha256").update(fs.readFileSync(url)).digest("hex");
const cases = fs.readdirSync(caseDir).filter((f) => f.endsWith(".json")).sort().map((f) => [f, JSON.parse(fs.readFileSync(new URL(f, caseDir), "utf8"))]);
const valid = () => JSON.parse(cases.find(([f]) => f === "valid.json")[1].document_text);
const seal = (doc) => { const { payload_sha256: _x, ...rest } = doc; return { ...rest, payload_sha256: documentDigest(rest) }; };
const bytesOf = (doc) => canonicalBytes(doc);
const flat = (rules) => [...new Set(rules.map((r) => r.split(":")[0]))].sort();

test("contrat et jeu d'essai v2 : copies à l'octet, mêmes empreintes que la Factory", () => {
  const listed = Object.fromEntries(fs.readFileSync(new URL("SHA256SUMS", caseDir), "utf8").split("\n").filter(Boolean).map((line) => line.split("  ").reverse()));
  assert.deepEqual(Object.keys(listed).sort(), ["site_commerce_v2.md", ...cases.map(([f]) => f)].sort());
  assert.deepEqual(fs.readdirSync(caseDir).sort(), [...cases.map(([f]) => f), "SHA256SUMS"].sort(), "aucun fichier de plus ni de moins");
  assert.equal(cases.length, 8);
  assert.equal(sha(contract), listed["site_commerce_v2.md"]);
  for (const [file] of cases) assert.equal(sha(new URL(file, caseDir)), listed[file], file);
});

for (const [file, c] of cases) {
  test(`jeu d'essai commun v2 : ${c.case_id}`, () => {
    assert.equal(file, `${c.case_id}.json`);
    const verdict = validateCommerce(new TextEncoder().encode(c.document_text));
    assert.equal(verdict.accepted, c.expected.accepted, JSON.stringify(verdict));
    if (!verdict.accepted) {
      assert.deepEqual(verdict.error_codes, c.expected.error_codes);
      assert.deepEqual(flat(verdict.rules), flat(c.expected.rules), `règles du site : ${verdict.rules.join(", ")}`);
    }
  });
}

test("v2 accepté : les textes du compte sont lus ; une version inconnue reste refusée", () => {
  const verdict = validateCommerce(bytesOf(valid()));
  assert.equal(verdict.accepted, true);
  assert.equal(verdict.document.contract_version, "site_commerce.v2");
  assert.match(verdict.document.account_messages.confirm.body, /\{lien\}/);
  assert.deepEqual(validateCommerce(bytesOf(seal({ ...valid(), contract_version: "site_commerce.v3" }))).error_codes, ["SCHEMA_UNSUPPORTED"]);
  const messages = valid().account_messages;
  const rules = (over) => { const v = validateCommerce(bytesOf(seal({ ...valid(), account_messages: { ...messages, ...over } }))); return v.accepted ? [] : v.rules; };
  assert.deepEqual(rules({ reset: { subject: "Accès", body: "Sans lien." } }), ["account_messages.link_missing"]);
  assert.deepEqual(rules({ confirm: { subject: "S", body: "{lien} et {numero}" } }), ["account_messages.placeholder"]);
  assert.deepEqual(rules({ erased: { subject: "x".repeat(201), body: "Effacé." } }), ["account_messages.erased.subject"]);
  assert.deepEqual(rules({ erased: { subject: "Effacé", body: "a\u0000b" } }), ["account_messages.erased.body"]);
  assert.deepEqual(rules({ confirm: { subject: "S", body: "{lien}\rfin" } }), ["account_messages.confirm.body"], "\\r refusé, comme chez la Factory (première lecture Codex)");
  assert.deepEqual(rules({ confirm: { subject: "S", body: "{lien}\tsuite" } }), ["account_messages.confirm.body"], "tabulation refusée aussi : \\n seul (lecture Codex de la PR Factory)");
  assert.deepEqual(rules({ reset: { subject: "Accès\tPRODES", body: "{lien}" } }), ["account_messages.reset.subject"]);
  assert.deepEqual(rules({ confirm: { subject: "S", body: "{lien}", extra: 1 } }), ["account_messages.confirm"]);
  assert.deepEqual(rules({ reset: { subject: "Accès", body: "Deux fois {lien} et {lien}" } }), [], "la marque peut revenir");
});

test("accusé : il reprend la version du document reçu, et la séquence se juge entre versions", () => {
  const v1 = { ...valid(), contract_version: "site_commerce.v1" };
  delete v1.account_messages;
  const first = decideCommerce(bytesOf(seal({ ...v1, commerce_sequence: 1 })), null, NOW, keyring, "ack-1");
  assert.equal(first.outcome, "ACTIVATED");
  assert.equal(first.ack.contract_version, "site_commerce.v1");
  const active = { document: first.document, ack: first.ack };
  const next = decideCommerce(bytesOf(seal({ ...valid(), commerce_sequence: 2 })), active, NOW, keyring, "ack-1");
  assert.equal(next.outcome, "ACTIVATED");
  assert.equal(next.ack.contract_version, "site_commerce.v2");
  assert.equal(verifyAck(next.ack, keyring, "ack-1", next.document), true);
  assert.equal(verifyAck({ ...next.ack, contract_version: "site_commerce.v1" }, keyring, "ack-1", next.document), false, "un accusé v1 ne vaut pas pour un document v2");
  const collision = decideCommerce(bytesOf(seal({ ...valid(), commerce_sequence: 1 })), active, NOW, keyring, "ack-1");
  assert.deepEqual([collision.outcome, collision.error_codes], ["REJECTED", ["SEQUENCE_COLLISION"]], "même séquence, autre version : autre empreinte");
});
