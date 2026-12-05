// Mode --target de l'outil de charge, contre un FAUX serveur qui enregistre chaque requête : lecture seule (que des GET, jamais les métriques ni une écriture),
// arrêt à la première réponse 5xx, au fichier d'arrêt, et quand le site disparaît. Aucune base, aucun vrai site.
// Prérequis : npm run c0:build && npm run bc2:build && npm run bc4:build (l'outil importe les aides de test). Exécution : node --test tests/load/visit20-target.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const TOOL = path.join(import.meta.dirname, "visit20.mjs");
const HOME = '<html><a href="/categorie/rubrique-x">r</a><a href="/famille/fiche-x">f</a></html>';

async function fake(behaviour = () => 200) {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    const status = behaviour(seen.length);
    res.writeHead(status, { "content-type": "text/html" });
    res.end(req.url === "/" || req.url.startsWith("/categorie") ? HOME : "ok");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { seen, server, url: `http://127.0.0.1:${server.address().port}` };
}
function run(url, extra = [], { onStart } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [TOOL, "--target", url, "--visitors", "3", "--seconds", "20", ...(extra.includes("--think") ? [] : ["--think", "100-300"]), ...extra], { env: { PATH: process.env.PATH, HOME: process.env.HOME }, stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; let err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    onStart?.(child);
    child.on("exit", () => { try { resolve(JSON.parse(out)); } catch { resolve({ raw: out, err }); } });
  });
}

test("--target : lecture seule, que des GET, jamais les métriques, durée complète sans erreur", async () => {
  const f = await fake();
  const r = await run(f.url, ["--seconds", "4"]);
  f.server.close();
  assert.equal(r.aborted, null, JSON.stringify(r).slice(0, 300));
  assert.ok(f.seen.length > 20);
  assert.ok(f.seen.every((l) => l.startsWith("GET ")), "aucune écriture");
  assert.ok(!f.seen.some((l) => /metrics|\/api\/site\/(quote|order|message)|compte|account/.test(l)), "aucun appel aux métriques, aux demandes ni aux comptes");
});

test("--target : arrêt à la première réponse 5xx", async () => {
  const f = await fake((n) => (n > 12 ? 503 : 200));
  const t0 = Date.now();
  const r = await run(f.url);
  f.server.close();
  assert.match(r.aborted, /503/);
  assert.ok(Date.now() - t0 < 8000, "arrêt rapide, pas la durée complète");
});

test("--target : arrêt en moins de 2 s quand le fichier d'arrêt apparaît (même pendant la réflexion d'un visiteur)", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "visit20-"));
  const stop = path.join(dir, "stop");
  const f = await fake();
  let at = 0;
  const r = await run(f.url, ["--abort-file", stop, "--think", "6000-7000"], { onStart: () => setTimeout(() => { writeFileSync(stop, ""); at = Date.now(); }, 2500) });
  const took = Date.now() - at;
  f.server.close(); rmSync(dir, { recursive: true, force: true });
  assert.match(r.aborted, /fichier d'arrêt/);
  assert.ok(took < 1500, `arrêt ${took} ms après le fichier`);
});

test("--target : arrêt quand le site disparaît (connexion refusée)", async () => {
  const f = await fake();
  const r = await run(f.url, [], { onStart: () => setTimeout(() => f.server.closeAllConnections() || f.server.close(), 2000) });
  assert.match(r.aborted, /injoignable|délai/);
});

test("--target : arrêt au premier délai dépassé (le site répond mais ne termine plus)", async () => {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.url);
    if (seen.length > 12) return; // plus aucune réponse
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url === "/" || req.url.startsWith("/categorie") ? HOME : "ok");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const r = await run(`http://127.0.0.1:${server.address().port}`);
  server.closeAllConnections(); server.close();
  assert.match(r.aborted, /injoignable|délai/);
  assert.ok(r.elapsed_s < 20, "arrêt après le premier délai de 10 s, pas la durée complète");
});
