// Famille 32 — une génération restée en attente (STAGE_HOLD) ne bloque pas la suivante (préparation A3 l4, demande EC du 19/12).
// Côté site seul, synthétique, cas C0 de la Factory : base s10 active ; une génération 11 reste en HOLD ; une autre génération 11,
// correcte (autre publication, autre empreinte), doit être activée sans intervention ; l'ancienne génération en HOLD ne peut
// plus remplacer la génération active ensuite. Deux causes d'attente rejouées : retrait inexpliqué et date de capture dans le futur.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { activateBase, body, fullFlow, loadCase, newPool, outcomeOf, pointer, resetDb } from "./helpers.mjs";

let pool;
before(async () => { pool = newPool(); });
after(async () => { await pool.end(); });

const statusOf = async (sha) => (await pool.query("SELECT status FROM site_generation WHERE payload_sha256 = $1", [sha])).rows.map((r) => r.status);

for (const holdCase of ["F_FULL_CORRUPT.massive_withdrawal_unexplained", "F_FULL_CORRUPT.as_of_in_future"]) {
  test(`${holdCase} reste en HOLD, puis la génération 11 correcte (legit_withdrawals_listed) est activée ; l'ancienne en HOLD ne revient pas`, async () => {
    await resetDb();
    await activateBase(pool);
    const base = await pointer(pool);
    assert.equal(base.catalogue_sequence, "10");

    const held = loadCase(holdCase);
    const legit = loadCase("F_FULL_CORRUPT.legit_withdrawals_listed");
    assert.equal(held.doc.catalogue_sequence, 11);
    assert.equal(legit.doc.catalogue_sequence, 11, "même séquence, autre publication : le cas le plus dur pour la reprise");
    assert.notEqual(held.doc.payload_sha256, legit.doc.payload_sha256);

    // (1) La génération fautive reste en attente : rien d'activé, pointeur inchangé.
    const h = await fullFlow(pool, held);
    assert.equal(h.activated.status, 202, Buffer.from(h.activated.body).toString().slice(0, 300));
    assert.equal(outcomeOf(h.activated).outcome, "STAGE_HOLD");
    assert.deepEqual(await pointer(pool), base);
    assert.deepEqual(await statusOf(held.doc.payload_sha256), ["HOLD"]);

    // (2) La génération suivante, correcte, passe sans que l'attente soit levée à la main.
    const l = await fullFlow(pool, legit);
    assert.equal(l.activated.headers["x-c0-outcome"], "ACTIVATED", Buffer.from(l.activated.body).toString().slice(0, 300));
    const now = await pointer(pool);
    assert.equal(now.catalogue_sequence, "11");
    assert.equal(now.payload_sha256.trim(), legit.doc.payload_sha256);
    assert.deepEqual(await statusOf(legit.doc.payload_sha256), ["ACTIVE"]);

    // (3) La génération restée en attente ne peut plus prendre la place de la génération active.
    const again = await fullFlow(pool, held);
    assert.notEqual(again.activated.headers["x-c0-outcome"], "ACTIVATED");
    assert.notEqual(outcomeOf(again.activated).outcome, "ACTIVATED", JSON.stringify(body(again.activated)).slice(0, 300));
    assert.deepEqual(await pointer(pool), now, "la génération active reste la génération correcte");
  });
}
