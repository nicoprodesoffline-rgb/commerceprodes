// c-7 : le fichier d'essai d'un message de compte apparaît d'un seul coup, entier. Aucune base, aucun envoi ; adresse inventée.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const fs = require("node:fs/promises");
const { accountMail } = require("../../.accounts-build/lib/site-accounts/mail.js");

const client = { query: async () => ({ rows: [], rowCount: 0 }), release() {} };
const pool = { connect: async () => client, query: client.query };
const user = { id: "u-inventé", email: "personne@example.invalid" };
const run = async (rename) => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "prodes-mail-")));
  const real = fs.rename;
  fs.rename = (from, to) => rename(real, from, to);
  try { await accountMail(pool, { SITE_ACK_MAIL_MODE: "fichier", SITE_ACK_MAIL_DIR: dir }, user, "two_factor_changed"); } finally { fs.rename = real; }
  return dir;
};

test("le nom définitif n'existe qu'une fois le message entier écrit", async () => {
  const seen = [];
  const dir = await run(async (real, from, to) => { seen.push({ existe: existsSync(to), entier: readFileSync(from, "utf8").endsWith("\r\n") }); await real(from, to); });
  assert.deepEqual(seen, [{ existe: false, entier: true }]);
  const files = readdirSync(dir);
  assert.equal(files.length, 1);
  assert.match(files[0], /^compte-[0-9a-f-]{36}\.eml$/);
});

test("échec avant la fin : aucun fichier ne reste", async () => {
  let dir;
  await assert.rejects(run(async (_real, from) => { dir = path.dirname(from); throw new Error("disque plein (simulé)"); }), /disque plein/);
  assert.deepEqual(readdirSync(dir), []);
});

test("le message de fin d'effacement passe par la même écriture", () => {
  const erasure = readFileSync(new URL("../../lib/site-accounts/erasure.ts", import.meta.url), "utf8");
  assert.match(erasure, /await writeWholeFile\(file, mime\)/);
});
