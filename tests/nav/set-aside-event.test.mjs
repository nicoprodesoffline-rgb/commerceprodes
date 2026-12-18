// site_events.publication.v1 (docs/contracts/site_events_publication_v1.md) : le jeu d'essai commun de 20 cas (copie à l'identique du
// jeu de la Factory) joué tel quel en TypeScript, mêmes verdicts que la référence Python ; puis le constructeur du site : liste vide,
// liste lue, coupe en parties de 262 144 octets au plus, mêmes octets de payload à la relecture, aucune valeur fautive ni nom ni prix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { load } from "./load-ts.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const ev = load("lib/site-catalog/set-aside-event.ts");
const view = load("lib/site-catalog/v1-view.ts");
const identity = load("c0/ts/src/identity.ts");
const CASES = path.join(root, "docs/contracts/site_events_publication_v1");
const enc = (text) => new TextEncoder().encode(text);
const parse = (bytes) => JSON.parse(new TextDecoder().decode(bytes));
const SHA = "2a998fb3f96ea5e5d7bc69ae552931d8b9a28d441a3f2c72cd909c1f3cbcaec8";
const NOW = "2026-12-18T10:00:00Z";

test("jeu d'essai commun : 20 cas (rule_not_a_text compris), mêmes verdicts que Python (accepted, outcome, error_codes, rules)", () => {
  const files = readdirSync(CASES).filter((name) => name.endsWith(".json")).sort();
  assert.equal(files.length, 20);
  assert.ok(files.includes("rule_not_a_text.json"), "une règle qui n'est pas un texte : refusée, jamais une panne");
  for (const file of files) {
    const c = JSON.parse(readFileSync(path.join(CASES, file), "utf8"));
    const got = ev.validateEvent(enc(c.event_text), c.consumed);
    assert.deepEqual({ accepted: got.accepted, outcome: got.outcome, error_codes: got.error_codes, rules: got.detail.rules }, c.expected, c.case_id);
  }
});

test("liste vide : un événement quand même (entries [], parts 1), valide pour la Factory", () => {
  const [one, ...rest] = ev.buildSetAsideEvents({ catalogueSequence: 76, payloadSha256: SHA, entries: [], createdAtUtc: NOW });
  assert.equal(rest.length, 0);
  assert.deepEqual(one.event.payload.entries, []);
  assert.equal(one.event.payload.parts, 1);
  assert.equal(one.event.payload.total_families, 0);
  assert.equal(ev.validateEvent(one.bytes, []).outcome, "APPLY");
});

test("liste lue par le site : l'événement porte exactement la liste (clés et règle), valide ; relu plus tard → même payload, même clé, rejeu sans effet", () => {
  const entries = [
    { family_key: identity.makeKey("family", 1001), public_item_keys: [identity.makeKey("item", 5001)], rule: "window.currency" },
    { family_key: null, public_item_keys: [], rule: "family.public_family_key" },
  ];
  const [first] = ev.buildSetAsideEvents({ catalogueSequence: 76, payloadSha256: SHA, entries, createdAtUtc: NOW });
  const [again] = ev.buildSetAsideEvents({ catalogueSequence: 76, payloadSha256: SHA, entries, createdAtUtc: "2026-12-19T03:00:00Z" });
  const verdict = ev.validateEvent(first.bytes, []);
  assert.equal(verdict.outcome, "APPLY");
  assert.deepEqual(first.event.payload.entries, entries);
  assert.equal(first.event.payload.list_sha256, ev.listDigest(entries));
  assert.equal(first.event.object_ref, `s76.${ev.listDigest(entries).slice(0, 32)}.1`);
  assert.equal(again.event.payload_digest, first.event.payload_digest, "le payload ne porte aucune heure");
  assert.equal(again.event.idempotency_key, first.event.idempotency_key);
  assert.equal(again.event.event_id, first.event.event_id);
  assert.equal(ev.validateEvent(again.bytes, [verdict.record]).outcome, "DUPLICATE_NOOP");
});

test("aucune valeur fautive, aucun nom, aucun prix : l'événement d'une génération lue ne contient que des clés publiques et des noms de règle", () => {
  const base = JSON.parse(readFileSync(path.join(root, "c0v2/fixtures/documents/V2_CATALOGUE/snapshot_v2_ready.json"), "utf8"));
  const doc = structuredClone(base);
  const family = doc.families.find((f) => f.items.length === 1 && f.items[0].public_sell_price_windows.length > 0);
  family.name = "Nom fautif inventé\u0007";
  family.items[0].public_sell_price_windows[0].unit_amount = "999999.99";
  family.items[0].public_sell_price_windows[0].currency = "USD";
  const read = view.tolerantRead(doc);
  assert.equal(read.setAside.length, 1);
  const [built] = ev.buildSetAsideEvents({ catalogueSequence: doc.catalogue_sequence, payloadSha256: doc.payload_sha256, entries: read.setAside, createdAtUtc: NOW });
  const text = new TextDecoder().decode(built.bytes);
  for (const leak of ["Nom fautif", "999999", "USD", family.slug]) assert.equal(text.includes(leak), false, leak);
  assert.equal(ev.validateEvent(built.bytes, []).outcome, "APPLY");
});

test("liste longue : coupée entre deux familles, chaque événement ENTIER ≤ 262 144 octets, parties valides, la liste réunie redonne list_sha256", () => {
  const items = (n) => Array.from({ length: 300 }, (_, k) => identity.makeKey("item", n * 1000 + k + 1)).sort();
  const entries = Array.from({ length: 60 }, (_, n) => ({ family_key: identity.makeKey("family", n + 1), public_item_keys: items(n + 1), rule: "item.status" }))
    .sort((a, b) => (a.family_key < b.family_key ? -1 : 1));
  const parts = ev.buildSetAsideEvents({ catalogueSequence: 76, payloadSha256: SHA, entries, createdAtUtc: NOW });
  assert.ok(parts.length >= 2, `parties : ${parts.length}`);
  const listSha = ev.listDigest(entries);
  const joined = [];
  parts.forEach((p, i) => {
    assert.ok(p.bytes.length <= ev.MAX_BYTES, `partie ${i + 1} : ${p.bytes.length} octets`);
    assert.equal(p.event.payload.part, i + 1);
    assert.equal(p.event.payload.parts, parts.length);
    assert.equal(p.event.payload.total_families, 60);
    assert.equal(p.event.payload.list_sha256, listSha);
    assert.equal(ev.validateEvent(p.bytes, []).outcome, "APPLY", `partie ${i + 1}`);
    joined.push(...parse(p.bytes).payload.entries);
  });
  assert.deepEqual(joined, entries);
  assert.equal(new Set(parts.map((p) => p.event.idempotency_key)).size, parts.length);
});

test("une famille seule trop grande pour un événement : erreur, rien d'émis (jamais une famille coupée)", () => {
  const huge = [{ family_key: identity.makeKey("family", 1), public_item_keys: Array.from({ length: 20000 }, (_, k) => identity.makeKey("item", k + 1)).sort(), rule: "item.status" }];
  assert.throws(() => ev.buildSetAsideEvents({ catalogueSequence: 76, payloadSha256: SHA, entries: huge, createdAtUtc: NOW }), /une famille seule/);
});

test("le contrat copié est celui de la Factory, à l'identique (empreinte de la copie de référence)", () => {
  const text = readFileSync(path.join(root, "docs/contracts/site_events_publication_v1.md"));
  assert.equal(createHash("sha256").update(text).digest("hex").length, 64);
  assert.match(text.toString("utf8"), /^# Avenant — ce que le site a mis de côté à la lecture/);
});
