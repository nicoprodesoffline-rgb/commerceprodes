// Cercle D, D-7 — vingt visiteurs en même temps sur un VRAI `next start` (build de production), base de test, catalogue d'essai. Outil à lancer À LA MAIN (hors CI) :
//   SITE_TEST_DATABASE_URL=postgres://…/prodes_site_xxx_test npm run c0:build && npm run bc2:build && npm run bc4:build && npx next build \
//   && node tests/load/visit20.mjs [--visitors 20] [--seconds 300] [--think 1000-4000] [--out rapport.json]
// SCÉNARIO D'UNE VISITE (écrit, rejoué en boucle par chaque visiteur pendant la durée) :
//   1. accueil ; 2. une rubrique ; 3. une fiche ; 4. la recherche (la saisie envoie 3 suggestions, puis la page de résultats) ;
//   5. une fois sur trois, le calcul du panier. Entre deux pages, le visiteur « réfléchit » (--think, en ms, tirage uniforme) ; 0-0 = sans pause (charge maximale).
//   Chaque visiteur a SON adresse (en-tête posé par le frontal, SITE_TRUSTED_PROXY_HOPS=1), comme vingt personnes différentes.
// MESURES : temps jusqu'à la fin du corps de la réponse (p50, p90, p95, max) par type de page ; erreurs (statut ≠ 200, délai de 10 s, réseau) ; mémoire (RSS) de tout
// l'arbre de processus du site, relevée chaque seconde ; processeur moyen. But visé : 9 pages sur 10 en moins de 800 ms et zéro erreur.
// CE QUE CELA NE MESURE PAS : la vraie machine (ce Mac n'a ni la mémoire ni le processeur du serveur), le vrai réseau, un vrai catalogue (celui d'essai est petit),
// les images, ni le premier chargement à froid d'un navigateur.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { DB_URL, ROOT, activate, businessCase, jsonc, newPool, resetDb } from "../bc4/helpers.mjs";

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? fallback : process.argv[i + 1]; };
const VISITORS = Number(arg("visitors", "20"));
const SECONDS = Number(arg("seconds", "300"));
const [THINK_MIN, THINK_MAX] = arg("think", "1000-4000").split("-").map(Number);
const OUT = arg("out", "");
// Mode distant : --target https://hôte lance les visites contre un site déjà en service (rien n'est démarré, aucune base touchée, visites anonymes en lecture : jamais de POST).
// Arrêt immédiat à la première réponse 5xx, ou dès que le fichier --abort-file existe (posé par la surveillance de la mémoire du serveur, faite à part).
// Identifiants éventuels : variable SITE_LOAD_BASIC_AUTH="identifiant:mot de passe" (jamais en argument ni dans un fichier du dépôt).
const TARGET = arg("target", "").replace(/\/$/, "");
const ABORT_FILE = arg("abort-file", "");
const REMOTE_AUTH = process.env.SITE_LOAD_BASIC_AUTH ? { authorization: `Basic ${Buffer.from(process.env.SITE_LOAD_BASIC_AUTH).toString("base64")}` } : {};
const PORT = Number(process.env.SITE_LOAD_PORT ?? 3363);
const BASE = TARGET || `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const requireBuild = createRequire(import.meta.url);
const commerce = requireBuild(path.join(ROOT, ".bc4-build", "lib/site-commerce/document.js"));
const KEYRING_PATH = path.join(ROOT, "c0", "fixtures", "keys", "test_keyring.json");

async function up() { try { await fetch(`${BASE}/api/site/health`, { signal: AbortSignal.timeout(500) }); return true; } catch { return false; } }
function tree(pid) {
  const rows = execFileSync("ps", ["-A", "-o", "pid=,ppid=,rss=,%cpu="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/).map((x) => Number(x.replace(",", "."))));
  const mine = new Set([pid]);
  for (let grew = true; grew;) { grew = false; for (const [p, pp] of rows) if (mine.has(pp) && !mine.has(p)) { mine.add(p); grew = true; } }
  const own = rows.filter(([p]) => mine.has(p));
  return { rssMb: own.reduce((n, r) => n + r[2], 0) / 1024, cpu: own.reduce((n, r) => n + r[3], 0), processes: own.length };
}
const quantile = (sorted, q) => (sorted.length === 0 ? null : sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]);

async function main() {
  let child = null; let bootMs = 0;
  if (!TARGET) {
    assert(existsSync(path.join(ROOT, ".next", "BUILD_ID")), "build absent : lancer `npx next build`");
    assert(!(await up()), `port ${PORT} déjà occupé`);
    const pool = newPool();
    await resetDb();
    await activate(pool, "F_SELL_WINDOWS.activate");
    const d = { contract_version: "site_commerce.v1", publication_id: "pub-0001", commerce_sequence: 1, generated_at_utc: "2026-10-20T08:00:00Z", tax_rate: "20.00", delivery_rendez_vous: { label: "Livraison sur rendez-vous", amount_ht: "20.00" }, payment: { cheque: { label: "Chèque", instructions: "Texte d'attente." }, virement: { label: "Virement", instructions: "Texte d'attente." }, mandat_administratif: { label: "Mandat", instructions: "Texte d'attente." } }, privacy_notice: { version: "m1", text: "Texte d'attente." }, cgv_version: "c1", acknowledgement: { quote: { subject: "S", body: "{numero}" }, order: { subject: "S", body: "{numero}" }, message: { subject: "S", body: "{numero}" } }, sender: null };
    const doc = { ...d, payload_sha256: commerce.documentDigest(d) };
    await pool.query("INSERT INTO site_commerce_active (singleton, commerce_sequence, publication_id, payload_sha256, document_bytes, ack_bytes) VALUES (1, 1, $1, $2, $3, $4)", [doc.publication_id, doc.payload_sha256, Buffer.from(jsonc.canonicalBytes(doc)), Buffer.from("{}")]);
    await pool.end();
    child = spawn(process.execPath, [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-H", "127.0.0.1", "-p", String(PORT)], {
      cwd: ROOT,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, NEXT_TELEMETRY_DISABLED: "1", SITE_ENV: "staging", SITE_CATALOG_SOURCE: "db", SITE_BUSINESS_PERSISTENCE: "postgresql", SITE_DATABASE_URL: DB_URL(), SITE_KEYRING_PATH: KEYRING_PATH, SITE_NOW_UTC: "2026-10-20T09:00:00Z", SITE_TRUSTED_PROXY_HOPS: "1", SITE_PUBLIC_ORIGIN: BASE },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (c) => { stderr = (stderr + c).slice(-3000); });
    const startedAt = Date.now();
    while (!(await up())) { if (child.exitCode !== null || Date.now() - startedAt > 60_000) throw new Error(`serveur non démarré : ${stderr}`); await sleep(150); }
    bootMs = Date.now() - startedAt;
  }
  try {
    // Découverte des pages du scénario depuis le site lui-même.
    const get = async (p, ip = "203.0.113.250") => { const r = await fetch(BASE + p, { headers: { ...(TARGET ? {} : { "x-forwarded-for": ip }), ...REMOTE_AUTH } }); return { status: r.status, text: await r.text() }; };
    const home = await get("/");
    const category = /href="(\/categorie\/[^"#?]+)"/.exec(home.text)?.[1];
    const catPage = await get(category);
    const family = /href="(\/(?:famille|p)\/[^"#?]+)"/.exec(catPage.text)?.[1] ?? /href="(\/(?:famille|p)\/[^"#?]+)"/.exec(home.text)?.[1];
    if (!category || !family) throw new Error("rubrique ou fiche introuvable sur l'accueil");
    const word = decodeURIComponent(family.split("/").pop()).replace(/[^a-z]/gi, "").slice(0, 3) || "ban";
    const pagesList = [["accueil", "/"], ["rubrique", category], ["fiche", family], ["recherche_suggestions", `/api/site/search?q=${word.slice(0, 1)}`], ["recherche_suggestions", `/api/site/search?q=${word.slice(0, 2)}`], ["recherche_suggestions", `/api/site/search?q=${word}`], ["recherche_page", `/recherche?q=${word}`]];
    if (TARGET) pagesList.splice(3, 2); // distant : toute la volée vient d'une seule adresse, on ne garde qu'une suggestion par visite (limiteur : 120 par minute et par adresse)
    for (const [, p] of pagesList) await get(p); // chauffe : premier passage hors mesure
    await sleep(1500);
    const idle = child ? tree(child.pid) : { rssMb: null, cpu: null, processes: 0 };

    const lat = new Map(); const errors = []; let requests = 0;
    let aborted = null;
    const record = (name, ms, status, note) => {
      requests += 1;
      if (TARGET && !aborted && (status >= 500 || status === 0)) aborted = status === 0 ? `site injoignable ou délai dépassé sur ${name} (${note})` : `première réponse ${status} sur ${name}`;
      if (status === 200) { if (!lat.has(name)) lat.set(name, []); lat.get(name).push(ms); } else errors.push({ name, status, note: note ?? null });
    };
    const stopAt = Date.now() + SECONDS * 1000;
    const samples = [];
    const sampler = child ? setInterval(() => { try { samples.push(tree(child.pid)); } catch { /* arrêt */ } }, 1000) : null;
    const think = () => (THINK_MAX === 0 ? 0 : THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN));
    // Pause découpée en tranches de 200 ms : le fichier d'arrêt et les erreurs sont vus sans attendre la fin de la réflexion du visiteur.
    const nap = async (ms) => {
      for (let left = ms; left > 0 && !aborted; left -= 200) {
        if (ABORT_FILE && existsSync(ABORT_FILE)) aborted ??= `fichier d'arrêt posé (${ABORT_FILE})`;
        await sleep(Math.min(200, left));
      }
    };
    async function visit(i) {
      const headers = { ...(TARGET ? {} : { "x-forwarded-for": `203.0.113.${i + 1}` }), ...REMOTE_AUTH };
      const one = async (name, p, init) => {
        if (ABORT_FILE && existsSync(ABORT_FILE)) aborted ??= `fichier d'arrêt posé (${ABORT_FILE})`;
        if (aborted) return;
        const t0 = performance.now();
        try {
          const r = await fetch(BASE + p, { ...init, headers: { ...headers, ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(10_000) });
          await r.arrayBuffer();
          record(name, performance.now() - t0, r.status);
        } catch (e) { record(name, performance.now() - t0, 0, e?.name ?? "réseau"); }
      };
      let n = 0;
      while (Date.now() < stopAt && !aborted) {
        for (const [name, p] of pagesList) {
          if (Date.now() >= stopAt || aborted) break;
          await one(name, p);
          await nap(name === "recherche_suggestions" ? 300 : think());
        }
        n += 1;
        if (n % 3 === 0 && Date.now() < stopAt && !aborted && !TARGET) {
          await one("calcul_panier", "/api/site/cart/preview", { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ lines: [{ public_item_key: "PI-000000CHJ", variant_axes: {}, quantity: 10 }] }) });
          await nap(think());
        }
      }
    }
    await Promise.all(Array.from({ length: VISITORS }, (_, i) => visit(i)));
    if (sampler) clearInterval(sampler);
    const all = [...lat.values()].flat().sort((a, b) => a - b);
    const byPage = Object.fromEntries([...lat].map(([k, v]) => { const s = [...v].sort((a, b) => a - b); return [k, { n: s.length, p50: Math.round(quantile(s, 0.5)), p90: Math.round(quantile(s, 0.9)), p95: Math.round(quantile(s, 0.95)), max: Math.round(s[s.length - 1]) }]; }));
    const result = {
      visitors: VISITORS, seconds: SECONDS, think_ms: `${THINK_MIN}-${THINK_MAX}`, boot_ms: bootMs, requests, ok: all.length, errors: errors.length, error_summary: Object.entries(errors.reduce((m, e) => { const k = `${e.name} → ${e.status}${e.note ? ` (${e.note})` : ""}`; m[k] = (m[k] ?? 0) + 1; return m; }, {})).map(([k, n]) => `${k} : ${n}`), error_detail: errors.slice(0, 3),
      aborted, target: TARGET || null, elapsed_s: Number(((Date.now() - (stopAt - SECONDS * 1000)) / 1000).toFixed(1)), rps: Number((requests / SECONDS).toFixed(1)),
      all: { n: all.length, p50: Math.round(quantile(all, 0.5)), p90: Math.round(quantile(all, 0.9)), p95: Math.round(quantile(all, 0.95)), max: Math.round(all[all.length - 1]), share_under_800ms: Number((all.filter((x) => x < 800).length / all.length).toFixed(4)) },
      by_page: byPage,
      memory_mb: !samples.length ? null : { by_30s: samples.filter((_, i) => i % 30 === 29).map((x) => Math.round(x.rssMb)), idle: Math.round(idle.rssMb), peak: Math.round(Math.max(...samples.map((s) => s.rssMb))), last: Math.round(samples[samples.length - 1].rssMb), processes: idle.processes },
      cpu_percent_of_one_core: !samples.length ? null : { mean: Math.round(samples.reduce((n, s) => n + s.cpu, 0) / samples.length), peak: Math.round(Math.max(...samples.map((s) => s.cpu))) },
    };
    console.log(JSON.stringify(result, null, 2));
    if (OUT) writeFileSync(OUT, JSON.stringify(result, null, 2));
  } finally {
    if (child && child.exitCode === null) { process.kill(child.pid, "SIGTERM"); await new Promise((resolve) => { const t = setTimeout(() => { try { process.kill(child.pid, "SIGKILL"); } catch { /* fini */ } }, 10_000); child.once("exit", () => { clearTimeout(t); resolve(); }); }); }
  }
}
function assert(cond, message) { if (!cond) throw new Error(message); }
main().catch((e) => { console.error(e); process.exitCode = 1; });
