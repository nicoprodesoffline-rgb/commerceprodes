// Lot p18 « clé facultative » (contrat Factory ab4fcf759, PASS code sur 66bf652a7) : `item.commercial_state` peut être ABSENTE (= null), car la
// Factory ne l'envoie plus par défaut. Le RÉCEPTEUR du site accepte et sert la génération ; null reste accepté ; un état sans fenêtre est accepté ;
// un état avec fenêtre et une valeur inconnue restent refusés (SNAPSHOT_INVALID). Les verdicts sont écrits ici, sans VERDICTS.json : la recopie des
// fixtures attend le SHA Factory commun aux deux lots (clé facultative + maxime et bloc légal). Documents de fixtures identiques à ab4fcf759.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIVATE, ROOT, STAGE, VERIFY, body, deps, jsonc, mediaHeaders, newPool, resetDb, receiver, siteDb } from "./helpers.mjs";
import { load } from "../nav/load-ts.mjs";

const V2 = join(ROOT, "c0v2", "fixtures");
function loadV2(name) {
  const i = JSON.parse(readFileSync(join(V2, "cases", "V2_CATALOGUE", `${name}.json`), "utf8")).input;
  const bytes = new Uint8Array(readFileSync(join(V2, i.snapshot.$bytes)));
  return {
    bytes, doc: jsonc.parseBytes(bytes, 64 << 20), transport: i.transport, policy: i.policy, now: i.now_utc,
    media: i.media_store.map((m) => ({ sha256: m.sha256, bytes: new Uint8Array(readFileSync(join(V2, m.file.$media))) })),
  };
}
let pool;
before(async () => { pool = newPool(); });
after(async () => { await pool.end(); });

async function activated(name) {
  await resetDb();
  const c = loadV2(name);
  const d = deps(pool, { now: c.now, policy: c.policy });
  const staged = await STAGE(d, c);
  assert.equal(body(staged).outcome, "STAGED", `${name} : ${JSON.stringify(body(staged)).slice(0, 300)}`);
  for (const m of c.media) {
    const mime = m.bytes[0] === 0x25 ? "application/pdf" : m.bytes[0] === 0x89 ? "image/png" : "image/webp";
    assert.equal((await receiver.putMedia(d, m.sha256, m.bytes, mediaHeaders(m.sha256, m.bytes.length), mime)).status, 201, name);
  }
  assert.equal(body(await VERIFY(d, c)).generation.status, "VERIFIED", name);
  assert.equal((await ACTIVATE(d, c)).headers["x-c0-outcome"], "ACTIVATED", name);
  const active = await siteDb.getActiveGeneration(pool);
  assert.equal(active.status, "ACTIVE", `${name} : servie`);
  return active.snapshot.families.flatMap((f) => f.items);
}
async function refused(name) {
  await resetDb();
  const c = loadV2(name);
  const staged = await STAGE(deps(pool, { now: c.now, policy: c.policy }), c);
  assert.ok(staged.status >= 400, `${name} : refusé dès la réception`);
  assert.deepEqual(body(staged).error_codes, ["SNAPSHOT_INVALID"], name);
  assert.equal(await siteDb.getActiveGeneration(pool), null, `${name} : rien d'actif`);
}

test("génération SANS la clé sur un article : acceptée, activée et servie ; l'article se lit sans état (vendable, prix affiché)", async () => {
  const items = await activated("v2_commercial_state_absent");
  const bare = items.filter((it) => !("commercial_state" in it));
  assert.equal(bare.length, 1, "un article sans la clé, servi tel quel");
  assert.ok(bare[0].public_sell_price_windows.length > 0, "il garde sa fenêtre de prix");
  const { commercialStateOf } = load("lib/site-catalog/commercial-state.ts", {});
  assert.equal(commercialStateOf(bare[0]), null, "absente = null : ni « Sur demande » ni « Indisponible »");
});

test("clé à null : acceptée et servie", async () => {
  const items = await activated("v2_accepted");
  assert.ok(items.length > 0 && items.every((it) => it.commercial_state === null || !("commercial_state" in it)));
});

test("état sans fenêtre (on_request, unavailable) : accepté, servi, lu comme « Prix sur demande » / « Temporairement indisponible »", async () => {
  const { commercialStateOf, COMMERCIAL_STATE_LABEL } = load("lib/site-catalog/commercial-state.ts", {});
  for (const [name, state] of [["v2_commercial_state_on_request", "on_request"], ["v2_commercial_state_unavailable", "unavailable"]]) {
    const items = await activated(name);
    const it = items.find((i) => i.commercial_state === state);
    assert.ok(it, `${name} : l'état est servi`);
    assert.equal(it.public_sell_price_windows.length, 0);
    assert.equal(COMMERCIAL_STATE_LABEL[commercialStateOf(it)], state === "on_request" ? "Prix sur demande" : "Temporairement indisponible");
  }
});

test("état + fenêtre de prix : refusé ; valeur inconnue : refusée ; rien d'activé", async () => {
  await refused("v2_commercial_state_with_windows");
  await refused("v2_commercial_state_unknown");
});
