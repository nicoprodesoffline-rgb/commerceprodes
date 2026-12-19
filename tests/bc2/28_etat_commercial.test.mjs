// Lot E1 (V5.2), contrat Factory ee4a7f8e1 (branche prix/etat-commercial) : `item.commercial_state` ∈ {null, "on_request", "unavailable"} ; clé facultative depuis le lot p18 (absente = null).
// (1) Les 5 nouveaux cas du contrat donnent au RÉCEPTEUR du site les verdicts de VERDICTS.json.
// (2) Ordre de pose : le site est mis à jour AVANT que la Factory n'envoie la clé. Une génération déjà active, publiée SANS la clé, doit rester servie :
//     le site ne revalide pas le contrat à la lecture (lib/site-db/generation.ts : octets canoniques et empreinte seulement).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIVATE, ROOT, STAGE, VERIFY, body, deps, jsonc, mediaHeaders, newPool, resetDb, receiver, siteDb } from "./helpers.mjs";

const V2 = join(ROOT, "c0v2", "fixtures");
const VERDICTS = JSON.parse(readFileSync(join(V2, "VERDICTS.json"), "utf8")).cases;
const CASES = ["absent", "on_request", "unavailable", "unknown", "with_windows"].map((s) => `V2_CATALOGUE.v2_commercial_state_${s}`);

function loadV2(caseId) {
  const [scenario, name] = caseId.split(".");
  const i = JSON.parse(readFileSync(join(V2, "cases", scenario, `${name}.json`), "utf8")).input;
  const bytes = new Uint8Array(readFileSync(join(V2, i.snapshot.$bytes)));
  return {
    caseId, verdict: VERDICTS[caseId], bytes, doc: jsonc.parseBytes(bytes, 64 << 20), transport: i.transport, policy: i.policy, now: i.now_utc,
    media: i.media_store.map((m) => ({ sha256: m.sha256, bytes: new Uint8Array(readFileSync(join(V2, m.file.$media))) })),
  };
}

let pool;
before(async () => { pool = newPool(); });
after(async () => { await pool.end(); });

test("(1) les 5 cas « état commercial » du contrat : le récepteur rend le verdict déclaré (activé, ou refusé SNAPSHOT_INVALID sans rien activer)", async () => {
  for (const caseId of CASES) {
    assert.ok(VERDICTS[caseId], `${caseId} absent de VERDICTS.json (contrat non recopié)`);
    await resetDb();
    const c = loadV2(caseId);
    const d = deps(pool, { now: c.now, policy: c.policy });
    const staged = await STAGE(d, c);
    if (c.verdict.outcome === "REJECTED") {
      assert.ok(staged.status >= 400, `${caseId} : refusé dès la réception`);
      assert.deepEqual(body(staged).error_codes, c.verdict.error_codes, caseId);
      assert.equal(await siteDb.getActiveGeneration(pool), null, `${caseId} : rien d'actif`);
      continue;
    }
    assert.equal(c.verdict.outcome, "ACTIVATED");
    assert.equal(body(staged).outcome, "STAGED", caseId);
    for (const m of c.media) {
      const mime = m.bytes[0] === 0x25 ? "application/pdf" : m.bytes[0] === 0x89 ? "image/png" : "image/webp";
      assert.equal((await receiver.putMedia(d, m.sha256, m.bytes, mediaHeaders(m.sha256, m.bytes.length), mime)).status, 201, caseId);
    }
    assert.equal(body(await VERIFY(d, c)).generation.status, "VERIFIED", caseId);
    const activated = await ACTIVATE(d, c);
    assert.equal(activated.headers["x-c0-outcome"], "ACTIVATED", caseId);
    const active = await siteDb.getActiveGeneration(pool);
    assert.equal(active.status, "ACTIVE", `${caseId} : relu en base, intègre`);
    // Lot p18 « clé facultative » (contrat a909e8bb8, 1290f5a9d) : la clé peut manquer, absente = null ; sinon, liste fermée.
    const items = active.snapshot.families.flatMap((f) => f.items);
    const states = items.map((it) => ("commercial_state" in it ? it.commercial_state : null));
    assert.ok(states.length > 0 && states.every((s) => s === null || s === "on_request" || s === "unavailable"), `${caseId} : état lisible sur chaque article (absente = null)`);
    if (caseId.endsWith("_absent")) assert.ok(items.some((it) => !("commercial_state" in it)), `${caseId} : l'article sans la clé est servi tel quel`);
    if (!caseId.endsWith("_absent")) assert.ok(states.includes(caseId.endsWith("on_request") ? "on_request" : "unavailable"), `${caseId} : l'état du cas est servi`);
  }
});

test("(2) une génération v2 déjà active, publiée SANS la clé, reste servie après la mise à jour du contrat", async () => {
  await resetDb();
  const bytes = readFileSync(join(ROOT, "tests", "bc2", "etat-commercial", "snapshot_v2_avant_etat_commercial.json"));
  const ackBytes = readFileSync(join(ROOT, "tests", "bc2", "etat-commercial", "ack_v2_avant_etat_commercial.json"));
  const doc = jsonc.parseBytes(new Uint8Array(bytes), 64 << 20);
  assert.equal(doc.contract_version, "site_snapshot.v2");
  assert.ok(!bytes.toString("utf8").includes("commercial_state"), "le document témoin date d'avant la clé");
  // Ce qu'un site d'avant la mise à jour a écrit en base à l'activation (receiver.ts : INSERT site_generation puis pointeur) — rien de rejoué par le nouveau contrat.
  const g = await pool.query(
    `INSERT INTO site_generation (publication_id, projection_id, scope_key, catalogue_sequence, payload_sha256, snapshot_bytes, snapshot_json,
       transport_json, status, last_result, staged_at, verified_at, activated_at, ack_json, ack_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, convert_from($6, 'UTF8')::jsonb, '{}'::jsonb, 'ACTIVE', '{}'::jsonb, $7, $7, $7, $8::jsonb, $9) RETURNING id`,
    [doc.publication_id, doc.projection_id, doc.scope_key, doc.catalogue_sequence, doc.payload_sha256, bytes, "2026-11-17T06:30:00Z", ackBytes.toString("utf8"), ackBytes],
  );
  await pool.query("UPDATE site_active_pointer SET generation_id = $1, catalogue_sequence = $2, payload_sha256 = $3, activated_at = $4 WHERE singleton = 1",
    [g.rows[0].id, doc.catalogue_sequence, doc.payload_sha256, "2026-11-17T06:30:00Z"]);
  siteDb.resetGenerationCache();
  const active = await siteDb.getActiveGeneration(pool);
  assert.equal(active.status, "ACTIVE", "toujours servie : la lecture ne revalide pas le contrat");
  assert.equal(active.payload_sha256, doc.payload_sha256);
  const items = active.snapshot.families.flatMap((f) => f.items);
  assert.ok(items.length > 0);
  assert.ok(items.every((it) => !("commercial_state" in it)), "articles sans la clé, servis tels quels");
});
