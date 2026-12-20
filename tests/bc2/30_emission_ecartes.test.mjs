// Émission de site_events.publication.v1 (contrat §4, §6 ; mandat EC « émission des familles mises de côté »), sur base de test, documents inventés.
// Migration 033 posée, anciens types permis ; éteint = rien ; allumé = une ligne par partie, même sous lectures simultanées et entre processus ;
// liste vide émise ; écriture refusée ou base injoignable = catalogue servi, journal, nouvel essai plus tard.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { join } from "node:path";
import { ROOT, newPool, resetDb, testDatabaseUrl } from "./helpers.mjs";
import { load } from "../nav/load-ts.mjs";

const require = createRequire(import.meta.url);
const jsonc = require(join(ROOT, ".bc2-build", "c0/ts/src/jsonc.js"));
const v2snap = require(join(ROOT, ".bc2-build", "c0v2/ts/src/snapshot.js"));
const identity = require(join(ROOT, ".bc2-build", "c0/ts/src/identity.js"));

process.env.SITE_DATABASE_URL = testDatabaseUrl();
const source = load("lib/site-catalog/db-source.ts");
const generation = load("lib/site-db/generation.ts");
const emit = load("lib/site-catalog/set-aside-emit.ts");
const ev = load("lib/site-catalog/set-aside-event.ts");
const poolModule = load("lib/site-db/pool.ts");

const MO = 1024 * 1024;
const NOW = "2026-12-18T10:00:00Z";
const base = JSON.parse(readFileSync(join(ROOT, "c0v2/fixtures/documents/V2_CATALOGUE/snapshot_v2_ready.json"), "utf8"));
const tpl = base.families.find((f) => f.items.length === 1 && f.items[0].public_sell_price_windows.length > 0);
const sha = (text) => createHash("sha256").update(text).digest("hex");
const familyKey = (n) => identity.makeKey("family", 1000 + n);
const itemKey = (n) => identity.makeKey("item", 5000 + n);

function makeDoc(n, sequence, edit = () => {}) {
  const doc = structuredClone(base);
  doc.catalogue_sequence = sequence;
  doc.publication_id = `pub-emission-${sequence}`;
  doc.families = [];
  doc.media_refs = doc.media_refs.filter((m) => doc.categories.some((c) => c.image_sha256 === m.sha256));
  for (let i = 1; i <= n; i += 1) {
    const family = structuredClone(tpl);
    family.public_family_key = familyKey(i);
    family.slug = `famille-inventee-${i}`;
    family.image_main_sha256 = sha(`origine-${i}`);
    family.items[0].public_item_key = itemKey(i);
    family.items[0].public_media_refs = [];
    doc.families.push(family);
    doc.media_refs.push({ alt: null, derivatives: [{ height: 240, mime: "image/webp", sha256: sha(`derive-${i}`), size: 48, width: 320 }], mime: "image/jpeg", public_name: null, sha256: sha(`origine-${i}`), size: 12 * MO });
  }
  doc.manifest_counts = { families: n, items: n, media: doc.media_refs.length };
  edit(doc);
  doc.payload_sha256 = v2snap.payloadSha256(doc);
  return doc;
}

async function activate(doc) {
  const bytes = Buffer.from(jsonc.canonicalBytes(doc));
  await pool.query("UPDATE site_generation SET status = 'SUPERSEDED' WHERE status = 'ACTIVE'");
  const g = await pool.query(
    `INSERT INTO site_generation (publication_id, projection_id, scope_key, catalogue_sequence, payload_sha256, snapshot_bytes, snapshot_json,
       transport_json, status, last_result, staged_at, verified_at, activated_at, ack_json, ack_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, convert_from($6, 'UTF8')::jsonb, '{}'::jsonb, 'ACTIVE', '{}'::jsonb, $7, $7, $7, '{}'::jsonb, $8) RETURNING id`,
    [doc.publication_id, doc.projection_id, doc.scope_key, doc.catalogue_sequence, doc.payload_sha256, bytes, NOW, Buffer.from("{}")],
  );
  await pool.query("UPDATE site_active_pointer SET generation_id = $1, catalogue_sequence = $2, payload_sha256 = $3, activated_at = $4 WHERE singleton = 1",
    [g.rows[0].id, doc.catalogue_sequence, doc.payload_sha256, NOW]);
  generation.resetGenerationCache();
}

const rows = async (sequence) => (await pool.query(
  "SELECT event_id, event_type, contract_version, status, object_ref, event_bytes, payload FROM site_outbox_event WHERE catalogue_sequence = $1 ORDER BY object_ref", [sequence])).rows;
async function read(times = 1) {
  const src = new source.ActiveGenerationSource();
  const gens = await Promise.all(Array.from({ length: times }, () => src.getGeneration()));
  await emit.settleSetAsideEmissions();
  return gens[0];
}
const faulty = (d) => { d.families[1].items[0].public_sell_price_windows[0].currency = "USD"; };

let pool;
before(async () => { await resetDb(); pool = newPool(); });
after(async () => { delete process.env.SITE_SET_ASIDE_EVENTS_ENABLED; await pool.end(); await poolModule.getPool().end(); });
beforeEach(() => { emit.resetSetAsideEmissions(); });

test("migration 033 : posée ; type et version ajoutés, anciens permis, l'un ne va pas sans l'autre", async () => {
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE version = '033'")).rows[0].n, 1);
  const insert = (type, version, id) => pool.query(
    `INSERT INTO site_outbox_event (event_id, event_type, event_version, contract_version, created_at_utc, object_ref, idempotency_key, catalogue_sequence, payload, payload_digest, event_bytes)
     VALUES ($1, $2, 1, $3, '2026-12-18T10:00:00Z', $1, $4, 1, '{}'::jsonb, $5, '\\x7b7d'::bytea)`, [id, type, version, `${type}:${id}`, "0".repeat(64)]);
  await pool.query("BEGIN");
  try {
    await insert("order.received", "site_events.v1", "T-ancien-v1");
    await insert("message.received", "site_events.v2", "T-ancien-v2");
    await assert.rejects(insert("catalogue.set_aside", "site_events.v2", "T-melange"), /site_outbox_event_set_aside_contract/);
  } finally {
    await pool.query("ROLLBACK");
  }
  await assert.rejects(insert("order.received", "site_events.publication.v1", "T-melange-2"), /site_outbox_event_set_aside_contract/);
});

test("éteint (réglage vide, défaut) : catalogue servi, aucune ligne dans la boîte d'envoi", async () => {
  delete process.env.SITE_SET_ASIDE_EVENTS_ENABLED;
  await activate(makeDoc(5, 10, faulty));
  const gen = await read(3);
  assert.equal(gen.snapshot.families.length, 4);
  process.env.SITE_SET_ASIDE_EVENTS_ENABLED = "oui";                    // toute autre valeur que « 1 » : éteint
  await read(1);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM site_outbox_event")).rows[0].n, 0);
});

test("allumé : 10 lectures simultanées → UNE ligne, valide pour la Factory, la liste lue ; un autre processus relit → toujours une", async () => {
  process.env.SITE_SET_ASIDE_EVENTS_ENABLED = "1";
  await activate(makeDoc(5, 11, faulty));
  const doc = await read(10);
  assert.equal(doc.snapshot.families.length, 4);
  let lines = await rows(11);
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].event_type, lines[0].contract_version, lines[0].status], ["catalogue.set_aside", "site_events.publication.v1", "PENDING"]);
  assert.equal(ev.validateEvent(new Uint8Array(lines[0].event_bytes), []).outcome, "APPLY");
  assert.deepEqual(lines[0].payload.entries, source.setAsideOfActive().set_aside);
  assert.deepEqual(lines[0].payload.entries, [{ family_key: familyKey(2), public_item_keys: [itemKey(2)], rule: "window.currency" }]);
  const active = await generation.getActiveGeneration();
  assert.equal(lines[0].payload.payload_sha256, active.payload_sha256);
  emit.resetSetAsideEmissions();                                          // un autre processus (ou un redémarrage) relit la même génération
  await read(3);
  lines = await rows(11);
  assert.equal(lines.length, 1, "ON CONFLICT DO NOTHING : même contenu, même ligne");
});

test("allumé, rien d'écarté : la liste vide est émise aussi (entries [], parts 1)", async () => {
  process.env.SITE_SET_ASIDE_EVENTS_ENABLED = "1";
  await activate(makeDoc(3, 12));
  await read(2);
  const lines = await rows(12);
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0].payload.entries, []);
  assert.equal(lines[0].payload.parts, 1);
});

test("écriture refusée (migration absente) : catalogue servi, journal sans données, pas d'essai à chaque lecture, puis nouvel essai réussi", async () => {
  process.env.SITE_SET_ASIDE_EVENTS_ENABLED = "1";
  await pool.query("ALTER TABLE site_outbox_event DROP CONSTRAINT site_outbox_event_event_type_check");
  await pool.query("ALTER TABLE site_outbox_event ADD CONSTRAINT site_outbox_event_event_type_check CHECK (event_type IN ('quote.requested', 'order.received', 'message.received')) NOT VALID");
  await activate(makeDoc(5, 13, faulty));
  let now = Date.parse("2026-12-18T12:00:00Z");
  emit.setSetAsideEmissionClock(() => now);
  const errors = [];
  const original = console.error;
  console.error = (line) => errors.push(String(line));
  try {
    const gen = await read(2);
    assert.equal(gen.snapshot.families.length, 4, "l'affichage ne dépend pas de la boîte d'envoi");
    await read(3);
  } finally {
    console.error = original;
  }
  assert.equal(errors.length, 1, "un seul essai tant que le délai n'est pas passé");
  assert.match(errors[0], /génération 13 : liste des familles mises de côté non écrite \(code=23514\)/);
  assert.equal(errors[0].includes(familyKey(2)), false);
  assert.equal((await rows(13)).length, 0);
  await pool.query("ALTER TABLE site_outbox_event DROP CONSTRAINT site_outbox_event_event_type_check");
  await pool.query("ALTER TABLE site_outbox_event ADD CONSTRAINT site_outbox_event_event_type_check CHECK (event_type IN ('quote.requested', 'order.received', 'message.received', 'catalogue.set_aside'))");
  now += emit.RETRY_AFTER_MS;
  await read(1);
  assert.equal((await rows(13)).length, 1, "réessayé à une lecture suivante");
});

test("base injoignable à l'écriture : rien ne remonte à l'appelant, journal, pas de ligne", async () => {
  process.env.SITE_SET_ASIDE_EVENTS_ENABLED = "1";
  const url = new URL(testDatabaseUrl());
  url.pathname = "/prodes_site_emission_absente_test";
  const dead = poolModule.createPool(url.toString(), 1);
  const errors = [];
  const original = console.error;
  console.error = (line) => errors.push(String(line));
  try {
    emit.scheduleSetAsideEmission(() => dead, { catalogueSequence: 14, payloadSha256: "a".repeat(64), entries: [] });
    await emit.settleSetAsideEmissions();
  } finally {
    console.error = original;
    await dead.end();
  }
  assert.equal(errors.length, 1);
  assert.match(errors[0], /génération 14 : .* non écrite \(code=/);
  assert.equal((await rows(14)).length, 0);
});

/** Faux PostgreSQL : accepte la connexion (authentification sans mot de passe), puis coupe le socket à la première requête. */
async function cuttingServer() {
  const server = net.createServer((socket) => {
    let started = false;
    socket.on("data", () => {
      if (!started) {
        started = true;
        const ok = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0]);          // AuthenticationOk
        const ready = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]);              // ReadyForQuery (idle)
        socket.write(Buffer.concat([ok, ready]));
        return;
      }
      socket.destroy();                                                   // coupure au milieu de la première requête
    });
    socket.on("error", () => undefined);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

test("coupure de la base à la première requête d'écriture (revue QA, P1) : le processus vit, rien ne remonte, journal, nouvel essai plus tard", async () => {
  process.env.SITE_SET_ASIDE_EVENTS_ENABLED = "1";
  const server = await cuttingServer();
  const cut = poolModule.createPool(`postgres://prodes_site:x@127.0.0.1:${server.address().port}/prodes_site_coupure_test`, 1);
  const errors = [];
  const original = console.error;
  console.error = (line) => errors.push(String(line));
  try {
    emit.scheduleSetAsideEmission(() => cut, { catalogueSequence: 15, payloadSha256: "b".repeat(64), entries: [] });
    await emit.settleSetAsideEmissions();
    await new Promise((resolve) => setTimeout(resolve, 50));              // un « error » émis après le rejet ferait tomber le processus ici
  } finally {
    console.error = original;
    await cut.end().catch(() => undefined);
    server.close();
  }
  assert.ok(errors.some((line) => /génération 15 : .* non écrite/.test(line)), errors.join("\n"));
  const gen = await read(1);
  assert.ok(gen.snapshot.families.length > 0, "le catalogue reste servi");
});

test("refus du validateur (revue QA, P3-b) : noté UNE fois pour ce contenu, jamais réessayé", async () => {
  process.env.SITE_SET_ASIDE_EVENTS_ENABLED = "1";
  let now = Date.parse("2026-12-18T12:00:00Z");
  emit.setSetAsideEmissionClock(() => now);
  const twice = { family_key: familyKey(1), public_item_keys: [itemKey(1)], rule: "family.name" };
  const input = { catalogueSequence: 16, payloadSha256: "c".repeat(64), entries: [twice, { ...twice }] };   // même clé deux fois : refusé (entries_order)
  const errors = [];
  const original = console.error;
  console.error = (line) => errors.push(String(line));
  try {
    for (let k = 0; k < 3; k += 1) {
      emit.scheduleSetAsideEmission(() => pool, input);
      await emit.settleSetAsideEmissions();
      now += emit.RETRY_AFTER_MS * 2;
    }
  } finally {
    console.error = original;
  }
  assert.equal(errors.length, 1, errors.join("\n"));
  assert.match(errors[0], /génération 16 : .*refus(é|ée) par le validateur du contrat, non réessayé/);
  assert.equal((await rows(16)).length, 0);
});
