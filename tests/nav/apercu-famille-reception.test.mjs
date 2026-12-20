// Q18-062 — réception (§4.6) : les jeux communs V2_FAMILY_PREVIEW passés par la route du SITE (`storePreview`), base simulée en mémoire.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { load } from "./load-ts.mjs";

const V2 = path.resolve(import.meta.dirname, "../../c0v2/fixtures");
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(V2, file), "utf8"));
const { storePreview } = load("lib/site-publish/preview.ts");

function pool(media) {
  const saved = [];
  return {
    saved,
    async query(sql, params) {
      if (/FROM site_media/.test(sql)) return { rows: media.filter((m) => params[0].includes(m.sha256)) };
      if (/^INSERT INTO site_content_preview/.test(sql)) saved.push(params);
      return { rows: [] };
    },
  };
}

async function run(name, scenario = "V2_FAMILY_PREVIEW") {
  const { input } = readJson(`cases/${scenario}/${name}.json`);
  const db = pool(input.stored_media);
  const body = new Uint8Array(fs.readFileSync(path.join(V2, input.preview.$bytes)));
  const headers = { get: (h) => (h === "x-c0-key-id" ? input.transport.key_id : h === "x-c0-signature" ? input.transport.signature : null) };
  const answer = await storePreview({ pool: db, config: { keyring: readJson(input.keyring.$doc) }, now: () => input.now_utc }, body, headers);
  return { status: answer.status, json: JSON.parse(new TextDecoder().decode(answer.body)), saved: db.saved };
}

test("Q18-062 : chaque jeu commun rend par la route le verdict attendu ; seul un accepté est gardé", async () => {
  const expected = readJson("VERDICTS.json");
  const names = fs.readdirSync(path.join(V2, "cases/V2_FAMILY_PREVIEW")).map((f) => f.replace(/\.json$/, "")).filter((n) => n !== "fp_too_big");
  assert.ok(names.length >= 20, `${names.length} jeux`);
  for (const name of names) {
    const want = expected.cases[`V2_FAMILY_PREVIEW.${name}`];
    assert.ok(want, `verdict attendu introuvable : ${name}`);
    const got = await run(name);
    assert.equal(got.json.accepted, want.accepted, name);
    assert.deepEqual(got.json.error_codes ?? [], want.error_codes ?? [], name);
    assert.equal(got.saved.length, want.accepted ? 1 : 0, name);
    if (want.accepted) assert.match(got.json.path, /^\/apercu\/[0-9a-f]{32}$/);
  }
});

test("Q18-062 : au-delà de 1 Mio, 413 BODY_TOO_LARGE et rien n'est gardé", async () => {
  const got = await run("fp_too_big");
  assert.equal(got.status, 413);
  assert.deepEqual(got.json.error_codes, ["BODY_TOO_LARGE"]);
  assert.equal(got.saved.length, 0);
});

test("Q18-012 : chaque jeu commun V2_FAMILY_PDF rend par la route le verdict attendu ; accepté, l'adresse est celle du PDF", async () => {
  const expected = readJson("VERDICTS.json");
  const names = fs.readdirSync(path.join(V2, "cases/V2_FAMILY_PDF")).map((f) => f.replace(/\.json$/, ""));
  assert.ok(names.length >= 15, `${names.length} jeux`);
  for (const name of names) {
    const want = expected.cases[`V2_FAMILY_PDF.${name}`];
    assert.ok(want, `verdict attendu introuvable : ${name}`);
    const got = await run(name, "V2_FAMILY_PDF");
    assert.equal(got.json.accepted, want.accepted, name);
    assert.deepEqual(got.json.error_codes ?? [], want.error_codes ?? [], name);
    assert.equal(got.saved.length, want.accepted ? 1 : 0, name);
    if (want.accepted) assert.match(got.json.path, /^\/apercu\/[0-9a-f]{32}\/pdf$/, name);
  }
});
