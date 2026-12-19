// Cercle D, D-6 — le site vit quand la Factory est arrêtée. Un VRAI `next start` sur une base de test, SANS aucune Factory : on visite le catalogue, une rubrique,
// une fiche, la recherche et le calcul du panier, puis on envoie une demande de devis ; la demande attend dans le site (état PENDING), survit à un redémarrage du site,
// et sera lue par la Factory dès son retour. Une pièce posée dans le processus du site note chaque connexion sortante : il ne parle qu'à sa base.
// Exécution : SITE_TEST_DATABASE_URL=postgres://…/prodes_site_xxx_test npm run c0:build && npm run bc2:build && npm run bc4:build && npx next build && node --test --test-concurrency=1 tests/http/site-alone.test.mjs
// Ce que ce test ne mesure pas : la vraie machine, le vrai réseau, un vrai catalogue (celui d'essai est petit), l'horloge des promotions.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { DB_URL, KEYRING, ROOT, activate, events, freshness, jsonc, newPool, pollContext, rawSign, resetDb, siteRequest } from "../bc4/helpers.mjs";

const requireBuild = createRequire(import.meta.url);
const commerce = requireBuild(path.join(ROOT, ".bc4-build", "lib/site-commerce/document.js"));
const PORT = Number(process.env.SITE_ALONE_PORT ?? 3362);
const BASE = `http://127.0.0.1:${PORT}`;
const NOW = "2026-10-20T09:00:00Z";
const KEYRING_PATH = path.join(ROOT, "c0", "fixtures", "keys", "test_keyring.json");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const dbPort = Number(new URL(DB_URL()).port || 5432);

let pool, dir, trapFile, logFile, server;

// Pièce chargée dans le processus du site : chaque connexion sortante est écrite (hôte:port) ; rien n'est bloqué.
function writeTrap() {
  writeFileSync(trapFile, `const net = require("node:net"); const fs = require("node:fs");
const log = ${JSON.stringify(logFile)};
const original = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const a = args[0];
  const target = a && typeof a === "object" ? (a.path ? "unix:" + a.path : (a.host || "localhost") + ":" + a.port) : String(args[1] || "localhost") + ":" + a;
  try { fs.appendFileSync(log, target + "\\n"); } catch {}
  return original.apply(this, args);
};
`);
}
async function portAnswers() { try { await fetch(`${BASE}/api/site/health`, { signal: AbortSignal.timeout(500) }); return true; } catch { return false; } }
async function start() {
  assert.ok(existsSync(path.join(ROOT, ".next", "BUILD_ID")), "build absent : lancer `npx next build`");
  assert.equal(await portAnswers(), false, `port ${PORT} déjà occupé`);
  const child = spawn(process.execPath, [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-H", "127.0.0.1", "-p", String(PORT)], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NEXT_TELEMETRY_DISABLED: "1", NODE_OPTIONS: `--require ${trapFile}`,
      SITE_ENV: "staging", SITE_CATALOG_SOURCE: "db", SITE_BUSINESS_PERSISTENCE: "postgresql", SITE_DATABASE_URL: DB_URL(), SITE_KEYRING_PATH: KEYRING_PATH,
      SITE_NOW_UTC: NOW, SITE_REQUEST_LIMIT: "1000", SITE_RECEIPT_LIMIT: "1000", SITE_PUBLIC_ORIGIN: BASE,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const logs = [];
  child.stdout.on("data", (d) => logs.push(String(d)));
  child.stderr.on("data", (d) => logs.push(String(d)));
  let exited = false;
  child.on("exit", () => { exited = true; });
  const deadline = Date.now() + 40_000;
  while (!(await portAnswers())) {
    if (exited) throw new Error(`serveur arrêté au démarrage :\n${logs.join("")}`);
    if (Date.now() > deadline) throw new Error("serveur non prêt en 40 s");
    await sleep(150);
  }
  return { child, logs, isExited: () => exited };
}
async function stop(s) {
  if (!s || s.isExited()) return;
  const done = new Promise((resolve) => s.child.once("exit", resolve));
  process.kill(s.child.pid, "SIGTERM"); // PID lancé par ce test uniquement
  const timer = setTimeout(() => !s.isExited() && process.kill(s.child.pid, "SIGKILL"), 10_000);
  await done; clearTimeout(timer);
  for (let i = 0; i < 40 && (await portAnswers()); i += 1) await sleep(100);
}
async function installCommerce() {
  const d = {
    contract_version: "site_commerce.v1", publication_id: "pub-0001", commerce_sequence: 1, generated_at_utc: "2026-10-20T08:00:00Z", tax_rate: "20.00",
    delivery_rendez_vous: { label: "Livraison sur rendez-vous", amount_ht: "20.00" },
    payment: { cheque: { label: "Chèque", instructions: "Texte d'attente." }, virement: { label: "Virement", instructions: "Texte d'attente." }, mandat_administratif: { label: "Mandat", instructions: "Texte d'attente." } },
    privacy_notice: { version: "m1", text: "Texte d'attente." }, cgv_version: "c1",
    acknowledgement: { quote: { subject: "S", body: "{numero}" }, order: { subject: "S", body: "{numero}" }, message: { subject: "S", body: "{numero}" } }, sender: null,
  };
  const doc = { ...d, payload_sha256: commerce.documentDigest(d) };
  await pool.query("INSERT INTO site_commerce_active (singleton, commerce_sequence, publication_id, payload_sha256, document_bytes, ack_bytes) VALUES (1, 1, $1, $2, $3, $4)", [doc.publication_id, doc.payload_sha256, Buffer.from(jsonc.canonicalBytes(doc)), Buffer.from("{}")]);
}
const post = (p, body) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body });
function pollHeaders(cursor, limit, keyId = "c0-test-events-01") {
  const fresh = freshness();
  return { "x-c0-key-id": keyId, "x-c0-issued-at": fresh.issuedAt, "x-c0-nonce": fresh.nonce, "x-c0-signature": rawSign(keyId, events.EVENTS_POLL_DOMAIN, pollContext(cursor, limit, fresh)) };
}

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "site-alone-"));
  trapFile = path.join(dir, "trap.cjs"); logFile = path.join(dir, "connexions.log");
  writeTrap();
  await resetDb();
  pool = newPool();
  await activate(pool, "F_SELL_WINDOWS.activate");
  await installCommerce();
  server = await start(); // aucune Factory n'existe pendant tout ce fichier
});
after(async () => { await stop(server); if (pool) await pool.end(); if (dir) rmSync(dir, { recursive: true, force: true }); });

let first;
test("D-6 — accueil, rubrique, fiche, recherche et calcul du panier répondent, Factory arrêtée", async () => {
  const home = await fetch(`${BASE}/`);
  assert.equal(home.status, 200);
  const html = await home.text();
  const category = /href="(\/categorie\/[^"#?]+)"/.exec(html)?.[1];
  assert.ok(category, "l'accueil propose au moins une rubrique");
  const cat = await fetch(BASE + category);
  assert.equal(cat.status, 200, category);
  const catHtml = await cat.text();
  const family = /href="(\/(?:famille|p)\/[^"#?]+)"/.exec(catHtml)?.[1] ?? /href="(\/(?:famille|p)\/[^"#?]+)"/.exec(html)?.[1];
  assert.ok(family, "une fiche est proposée");
  const sheet = await fetch(BASE + family);
  assert.equal(sheet.status, 200, family);
  assert.match(await sheet.text(), /<h1/);
  const search = await fetch(`${BASE}/api/site/search?q=a`);
  assert.equal(search.status, 200);
  const preview = await post("/api/site/cart/preview", JSON.stringify({ lines: [{ public_item_key: "PI-000000CHJ", variant_axes: {}, quantity: 10 }] }));
  assert.equal(preview.status, 200, await preview.clone().text());
  const body = await preview.json();
  assert.ok(Array.isArray(body.lines) && body.lines.length === 1, "le panier est calculé par le site seul");
  assert.equal((await fetch(`${BASE}/panier`)).status, 200);
  assert.equal((await fetch(`${BASE}/api/site/health`)).status, 200);
});

test("D-6 — une demande de devis est reçue, elle attend (PENDING), survit à un redémarrage du site et sera lue à la reprise de la Factory", async () => {
  // 4e3a6fe8 (Q18-032/038/048 : téléphone obligatoire) → la demande part avec `siteRequest` (cas C0 + téléphone inventé).
  const request = siteRequest("F_QUOTE_ORDER.quote_priced");
  const sent = await post("/api/site/quote", JSON.stringify({ request, extras: { commerce_sequence: 1, privacy_notice: "m1" } }));
  assert.equal(sent.status, 200, await sent.clone().text());
  first = await sent.json();
  assert.equal(first.outcome, "RECEIVED");
  const rows = (await pool.query("SELECT event_id, status, object_ref FROM site_outbox_event")).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "PENDING");
  await sleep(3000); // la Factory ne vient pas : rien ne change
  assert.equal((await pool.query("SELECT status FROM site_outbox_event")).rows[0].status, "PENDING");
  // Le site redémarre (déploiement, panne) : la demande est toujours là.
  await stop(server);
  server = await start();
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM site_outbox_event WHERE status = 'PENDING'")).rows[0].n, 1);
  assert.equal((await fetch(`${BASE}/`)).status, 200, "le site revient seul, sans la Factory");
  // La Factory revient : sa première lecture signée trouve la demande.
  const poll = await fetch(`${BASE}/api/site/events?cursor=&limit=10`, { headers: pollHeaders(null, 10) });
  assert.equal(poll.status, 200, await poll.clone().text());
  const events1 = (await poll.json()).events;
  assert.equal(events1.length, 1);
  const event = jsonc.parseBytes(new Uint8Array(Buffer.from(events1[0].event_bytes_b64, "base64")), 262144);
  assert.equal(event.contract_version, "site_events.v2");
  assert.equal(event.event_type, "quote.requested");
});

test("D-6 — le site n'a parlé qu'à sa base : aucune connexion vers une Factory ni vers un autre service", async () => {
  const lines = readFileSync(logFile, "utf8").split("\n").filter(Boolean);
  assert.ok(lines.length > 0, "la pièce de contrôle voit bien les connexions de la base");
  const targets = [...new Set(lines)];
  for (const t of targets) {
    const [host, port] = [t.slice(0, t.lastIndexOf(":")), Number(t.slice(t.lastIndexOf(":") + 1))];
    assert.ok(["127.0.0.1", "localhost", "::1"].includes(host) && port === dbPort, `connexion inattendue : ${t}`);
  }
});
