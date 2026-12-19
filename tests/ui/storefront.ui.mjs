// Recette navigateur BC3 (Playwright, Chromium) sur la génération ACTIVE réelle posée par le receiver BC2.
//   PLAYWRIGHT_DIR=<dossier node_modules contenant playwright> CHROMIUM=<exécutable> \
//   UI_OUT=evidence/W1/BC3/raw/ui/<sha> AXE=<axe.min.js> npm run test:ui
// Prérequis : build Next déjà disponible ; test:ui compile C0 et BC2 avant de lancer la suite.
// Aucun téléchargement : Playwright et Chromium déjà présents localement sont réutilisés (chemins en paramètres).
// Serveur `next start` lancé/tué par CE script sur $SITE_TEST_PORT (défaut 3361), base $SITE_TEST_DATABASE_URL
// (test:ui utilise prodes_site_order_flow_test par défaut ; appel direct : prodes_site_bc3_test ; base locale `prodes_site_*`).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { activateOverHttp, addCloneFamilies, assertImmutabilityGuardEnabled, addRootCategories, dbUrl, makeGmceAccessories, makeGmceMixed, makeGmcePacks, makePoteletQuoteOnly, resetSiteDb } from "./site-setup.mjs";

// Cercle 5 : une commande demande l'adresse de livraison, un mode de règlement et l'acceptation des conditions de vente avant la confirmation.
async function fillOrder(page) {
  for (const [field, value] of Object.entries({ name: "STAGING_FIXTURE Service", line1: "7 allée Fictive", postal_code: "00000", city: "Val-Fictif" })) await page.locator(`#f-delivery-${field}`).fill(value);
  await page.locator("#f-payment-cheque").check();
  await page.locator("#f-terms").check();
}

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const PORT = Number(process.env.SITE_TEST_PORT ?? 3361);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = process.env.SITE_TEST_DATABASE_URL ?? "prodes_site_bc3_test";
const OUT = path.resolve(ROOT, process.env.UI_OUT ?? "evidence/W1/BC3/raw/ui/local");
const AXE = process.env.AXE;
mkdirSync(OUT, { recursive: true });
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? "", "/"));
const { chromium } = require("playwright");

const VIEWPORTS = { desktop: { width: 1440, height: 900 }, laptop: { width: 1024, height: 768 }, mobile: { width: 390, height: 844 } };
const journal = [];
const note = (line) => {
  journal.push(line);
  console.log(`# ${line}`);
};

let server;
let browser;
const db = new pg.Pool({ connectionString: dbUrl(DB), max: 2 });
const consoleErrors = [];

async function portAnswers() {
  try {
    await fetch(BASE + "/api/site/receipt", { signal: AbortSignal.timeout(500) });
    return true;
  } catch {
    return false;
  }
}

const CONTENT_DIR = mkdtempSync(path.join(tmpdir(), "prodes-ui-content-"));

async function startServer() {
  assert.equal(await portAnswers(), false, `port ${PORT} occupé`);
  const child = spawn(process.execPath, [path.join(ROOT, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(PORT)], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NEXT_TELEMETRY_DISABLED: "1",
      SITE_ENV: "staging",
      SITE_KEYRING_PATH: path.join(ROOT, "c0/fixtures/keys/test_keyring.json"),
      SITE_ACK_KEY_ID: "c0-test-ack-01",
      SITE_WITHDRAWAL_HOLD_POLICY: JSON.stringify({ max_withdrawals_without_release: null, released_expected_withdrawals_digest: null }),
      SITE_DATABASE_URL: dbUrl(DB),
      SITE_CATALOG_SOURCE: "db",
      SITE_BUSINESS_PERSISTENCE: "postgresql",
      SITE_REQUEST_LIMIT: "1000",   // cercle 5 (5.23) : bien plus de cinq envois par minute ici ; la limite a son propre essai (tests/bc4/http.e2e.mjs, D)
      SITE_CONTENT_DIR: CONTENT_DIR,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let exited = false;
  child.on("exit", () => (exited = true));
  const deadline = Date.now() + 30_000;
  while (!(await portAnswers())) {
    if (exited || Date.now() > deadline) throw new Error("serveur non démarré");
    await new Promise((r) => setTimeout(r, 150));
  }
  note(`serveur PID ${child.pid} port ${PORT} base ${new URL(dbUrl(DB)).pathname.slice(1)}`);
  return { child, isExited: () => exited };
}

async function stopServer(s) {
  if (!s || s.isExited()) return;
  const done = new Promise((r) => s.child.once("exit", r));
  process.kill(s.child.pid, "SIGTERM"); // PID lancé par ce script uniquement
  await done;
  note(`serveur PID ${s.child.pid} arrêté`);
}

async function scene(...cases) {
  await resetSiteDb(DB);
  for (const c of cases) await activateOverHttp(BASE, c);
}

async function newPage(viewport = VIEWPORTS.desktop, opts = {}) {
  const ctx = await browser.newContext({ viewport, locale: "fr-FR", ...opts });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(`${page.url()} : ${m.text()}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`${page.url()} : pageerror ${e.message}`));
  return page;
}

/** Capture pleine page. Le lien de consultation d'un reçu (code d'accès) est TOUJOURS masqué (revue BC3 F-05). */
async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true, mask: [page.getByTestId("receipt-link")], maskColor: "#1A1A18" });
  const where = page.url().replace(BASE, "").replace(/code=[^&]+/g, "code=<jeton masqué>");
  note(`capture ${path.relative(ROOT, file)} (${where}, ${page.viewportSize().width}×${page.viewportSize().height})`);
}

/** Pas de défilement horizontal du document (DA UX-P21 : « pas de body horizontal à 390 px »). */
async function assertNoHScroll(page, label) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(sw <= cw + 1, `${label} : défilement horizontal (${sw} > ${cw})`);
}

/** Tab jusqu'à un élément ; renvoie la séquence de focus (nom accessible approché) pour la preuve clavier. */
/**
 * V5, 02 §9.1 : « À q=1 et aucun accessoire sélectionné, PAS de total ligne redondant ; à q>1 sous-total lisible ». À 1, la région « qty-price » est donc vide,
 * et masquée (`empty:hidden`) : la réponse de l'aperçu pour la quantité affichée se lit sur son marqueur, posé par la fiche à l'arrivée de la ligne du serveur
 * (data-quote-state="line", data-quote-quantity = la quantité). Même garde que l'ancienne attente « Pour 1 : » (une ligne du serveur pour 1), jamais un délai fixe.
 */
function quoted(page, quantity = 1) {
  return page.locator(`[data-testid="qty-price"][data-quote-state="line"][data-quote-quantity="${quantity}"]`).waitFor({ state: "attached" });
}

async function tabTo(page, matcher, max = 80) {
  const seq = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      const label = el.getAttribute("aria-label") || (el.labels && el.labels[0]?.textContent) || el.textContent || el.getAttribute("value") || "";
      const target = el.closest("label") ?? el;
      const cs = getComputedStyle(target);
      const r = target.getBoundingClientRect();
      return { tag: el.tagName.toLowerCase(), type: el.getAttribute("type"), label: label.trim().replace(/\s+/g, " ").slice(0, 60), testid: el.getAttribute("data-testid"), outline: cs.outlineStyle, outlineWidth: cs.outlineWidth, h: Math.round(r.height), w: Math.round(r.width) };
    });
    seq.push(info);
    if (info && matcher(info)) return seq;
  }
  throw new Error(`élément non atteint au clavier en ${max} Tab : ${JSON.stringify(seq.slice(-5))}`);
}

function assertFocusVisible(seq, label) {
  const last = seq[seq.length - 1];
  assert.ok(last.outline !== "none" && last.outlineWidth !== "0px", `${label} : focus non visible (${JSON.stringify(last)})`);
}

async function runAxe(page, name) {
  if (!AXE || !existsSync(AXE)) return null;
  await page.addScriptTag({ path: AXE });
  const res = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] } });
    return { violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(" ")).slice(0, 5) })), passes: r.passes.length };
  });
  writeFileSync(path.join(OUT, `axe-${name}.json`), JSON.stringify(res, null, 2));
  note(`axe ${name} : ${res.violations.length} violation(s), ${res.passes} règles passées`);
  return res;
}

/** Cibles interactives visibles de moins de 24 px (WCAG 2.2 AA) et de moins de 34 px (DA-02). */
async function targetSizes(page) {
  return page.evaluate(() => {
    const out = { under24: [], under34: [] };
    for (const el of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")) {
      const t = el.matches("input.sr-only") ? el.closest("label") : el;
      if (!t || (t.matches(".sr-only") && document.activeElement !== t)) continue; // lien d'évitement : visible au focus
      const r = t.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(t).visibility === "hidden") continue;
      const name = (t.textContent || t.getAttribute("aria-label") || t.getAttribute("name") || t.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
      const s = `${t.tagName.toLowerCase()} « ${name} » ${Math.round(r.width)}×${Math.round(r.height)}`;
      if (Math.min(r.width, r.height) < 24) out.under24.push(s);
      else if (r.height < 34) out.under34.push(s);
    }
    return out;
  });
}

describe("BC3 — recette navigateur (Chromium)", () => {
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true });
    note(`Chromium ${browser.version()}`);
    server = await startServer();
  });
  after(async () => {
    await browser?.close();
    await stopServer(server);
    await db.end();
    writeFileSync(path.join(OUT, "journal.txt"), journal.join("\n") + "\n");
    writeFileSync(path.join(OUT, "console_errors.txt"), consoleErrors.join("\n") + "\n");
  });

  test("U1 — catalogue absent : page 503 rendue serveur (captures 1440/390)", async () => {
    await scene();
    for (const [vp, size] of [["desktop", VIEWPORTS.desktop], ["mobile", VIEWPORTS.mobile]]) {
      const page = await newPage(size);
      const res = await page.goto(BASE + "/");
      assert.equal(res.status(), 503);
      await page.getByRole("heading", { name: "Catalogue indisponible" }).waitFor();
      await assertNoHScroll(page, `503 ${vp}`);
      await shot(page, `U1-indisponible-503-${vp}`);
      await page.context().close();
    }
  });

  test("U2 — F_GMCE_VARIANTS : accueil, catégorie, fiche à variantes (1440/1024/390), sélection clavier, ajout au panier", async () => {
    await scene("F_GMCE_VARIANTS.activate");
    for (const [vp, size] of Object.entries(VIEWPORTS)) {
      const page = await newPage(size);
      await page.goto(BASE + "/");
      await assertNoHScroll(page, `accueil ${vp}`);
      await shot(page, `U2-accueil-${vp}`);
      await page.goto(BASE + "/categorie/signaletique");
      await assertNoHScroll(page, `catégorie ${vp}`);
      await shot(page, `U2-categorie-${vp}`);
      await page.goto(BASE + "/famille/gmce-demo");
      await quoted(page);
      await assertNoHScroll(page, `fiche ${vp}`);
      await shot(page, `U2-fiche-gmce-${vp}`);
      await page.context().close();
    }

    const page = await newPage();
    await page.goto(BASE + "/famille/gmce-demo");
    await quoted(page);
    // Génération de test : la galerie présente un état neutre, aucun média synthétique n'est affiché.
    const gallery = page.getByRole("group", { name: /^Photos de / });
    await gallery.getByTestId("media-missing").getByText("Visuel non disponible", { exact: true }).waitFor();
    assert.equal(await page.locator('img[src^="/media/"]').count(), 0, "aucune image de la génération de test");
    // Clavier : de « Aller au contenu » jusqu'au groupe « Taille », puis flèche → M.
    const seq = await tabTo(page, (i) => i.tag === "input" && i.type === "radio" && /^S$/.test(i.label));
    assertFocusVisible(seq, "radio taille");
    writeFileSync(path.join(OUT, "U2-ordre-tab-fiche.json"), JSON.stringify(seq, null, 1));
    note(`fiche : ${seq.length} Tab jusqu'au radio « Taille S » ; focus visible (${seq.at(-1).outline} ${seq.at(-1).outlineWidth})`);
    await page.keyboard.press("ArrowRight");
    await page.getByTestId("item-ref").getByText("PI-000102").waitFor();
    assert.match(page.url(), /\?article=PI-000000363$/, "adresse de la variante mise à jour");
    // Taille M choisie (flèche) : « Bleu + M » n'existe pas → « Bleu » est grisé et expliqué, mais reste cliquable (il ajusterait la taille).
    assert.equal(await page.locator('input[type=radio][value="bleu"]').isDisabled(), false);
    assert.equal(await page.locator('input[type=radio][value="bleu"]').getAttribute("data-compatible"), "false");
    await page.getByText(/Grisé : aucune variante publiée avec Taille « M » : Bleu/).waitFor();
    await shot(page, "U2-fiche-gmce-rouge-M-bleu-desactive");
    // Quantité au clavier puis Entrée sur « Ajouter au panier ».
    await page.getByLabel("Quantité", { exact: true }).fill("3");
    await page.getByTestId("qty-price").getByText(/^Pour 3 : /).waitFor();
    await page.getByRole("button", { name: "Ajouter au panier" }).focus();
    await page.keyboard.press("Enter");
    await page.locator('[role="status"]').getByText(/Ajouté au panier — 3 × Couleur : Rouge · Taille : M/).waitFor();
    // Le tiroir du panier s'ouvre après un ajout : on le referme (Échap) avant de réutiliser le bouton d'ajout.
    await page.keyboard.press("Escape");
    await page.getByTestId("cart-drawer").waitFor({ state: "hidden" }).catch(() => {});
    // Même variante ajoutée de nouveau : incrément de la ligne, pas de seconde ligne (C0 R-01).
    // La quantité minimale de cette variante est 3 (plus petit palier publié) : on rajoute 3, jamais moins.
    await page.getByLabel("Quantité", { exact: true }).fill("3");
    await page.getByTestId("qty-price").getByText(/^Pour 3 : /).waitFor();
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await page.locator('[role="status"]').getByText(/Ajouté au panier — 3 ×/).waitFor();
    await page.goto(BASE + "/panier");
    await page.getByTestId("cart-total").getByText(/78,00/).waitFor(); // 6 × 13,00 (sélection serveur R-GMCE-102)
    assert.equal(await page.getByTestId("cart-line").count(), 1);
    for (const [vp, size] of Object.entries(VIEWPORTS)) {
      await page.setViewportSize(size);
      await assertNoHScroll(page, `panier ${vp}`);
      await shot(page, `U2-panier-${vp}`);
    }
    await page.context().close();
  });

  test("U3 — parcours devis complet au clavier sur la génération ACTIVE → « Demande de devis reçue », ligne en base, reçu consultable", async () => {
    const page = await newPage();
    await page.goto(BASE + "/famille/gmce-demo?article=PI-00000037S");
    await quoted(page);
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await page.locator('[role="status"]').getByText(/Ajouté au panier/).waitFor();
    await page.goto(BASE + "/panier");
    await page.getByTestId("go-order").waitFor();
    await page.getByTestId("go-quote").click();
    await page.waitForURL(/\/devis$/);
    await page.getByRole("heading", { name: "Récapitulatif" }).waitFor();
    // Envoi à vide : résumé des erreurs focalisé, erreurs sous les champs.
    await page.getByTestId("submit").click();
    await page.getByTestId("error-summary").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "error-summary");
    await shot(page, "U3-devis-erreurs");
    // Saisie au clavier : Tab depuis le résumé jusqu'aux champs.
    await page.locator("#f-organisation_name").focus();
    await page.keyboard.type("STAGING_FIXTURE Mairie de Test");
    await page.keyboard.press("Tab");
    await page.keyboard.type("STAGING_FIXTURE Contact");
    await page.keyboard.press("Tab");
    await page.keyboard.type("achats@example.invalid");
    // 4e3a6fe8 (Q18-032/038/048) → le téléphone est obligatoire sur le devis.
    await page.locator("#f-phone").focus();
    await page.keyboard.type("04 00 00 00 00");
    await page.locator("#f-message").focus();
    await page.keyboard.type("Délai souhaité : fin novembre.");
    const seq = await tabTo(page, (i) => i.testid === "submit", 10);
    assertFocusVisible(seq, "bouton d'envoi");
    await page.keyboard.press("Enter");
    await page.getByTestId("result-received").waitFor();
    const ref = await page.getByTestId("receipt-ref").textContent();
    assert.match(ref, /^QR-[0-9a-f]{32}$/);
    const link = await page.getByTestId("receipt-link").textContent();
    assert.match(link, /\/recu#ref=QR-[0-9a-f]{32}&code=/);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "res-h", "focus sur le titre du résultat");
    await shot(page, "U3-devis-recu");
    const row = (await db.query("SELECT status, (SELECT count(*)::int FROM site_quote_line l WHERE l.quote_id = q.id) AS n, message FROM site_quote_request q WHERE quote_ref = $1", [ref])).rows[0];
    assert.deepEqual(row, { status: "RECEIVED", n: 1, message: "Délai souhaité : fin novembre." });
    note(`devis ${ref} persisté (1 ligne, message conservé)`);
    // Le devis conserve le panier ; le jeton n'est stocké nulle part dans le navigateur.
    const storage = await page.evaluate(() => JSON.stringify(window.localStorage));
    assert.ok(!storage.includes(link.split("code=")[1]), "jeton absent du stockage local");
    // Consultation par le lien (fragment, jamais envoyé au serveur dans l'adresse de la page).
    const requested = [];
    page.on("request", (r) => requested.push(r.url()));
    await page.goto(link);
    await page.getByTestId("receipt-found").waitFor();
    assert.ok(requested.some((u) => u.includes("/recu") && !u.includes("code=")), "page /recu demandée sans le code");
    // Revue F-04 : après consultation, ni l'adresse, ni l'historique, ni le champ ne gardent le code.
    assert.equal(await page.evaluate(() => window.location.pathname + window.location.hash), "/recu", "fragment retiré de l'adresse");
    assert.equal(await page.locator("#r-code").inputValue(), "", "champ du code vidé");
    await shot(page, "U3-recu-consulte");
    await page.getByRole("link", { name: "Panier", exact: true }).first().click();
    await page.waitForURL(/\/panier$/);
    await page.goBack();
    await page.waitForURL(/\/recu$/);
    await page.locator("#r-ref").waitFor({ timeout: 10_000 }).catch(async (e) => {
      await shot(page, "U3-DEBUG-retour");
      throw new Error(`retour : ${page.url()} — ${(await page.locator("main").innerText()).slice(0, 300)} — ${e.message}`);
    });
    assert.equal(await page.getByTestId("receipt-found").count(), 0, "« Retour » ne réaffiche pas le reçu sans ressaisie");
    assert.equal(await page.locator("#r-code").inputValue(), "");
    assert.ok(!(await page.evaluate(() => window.location.href)).includes("code="), "aucun code dans l'adresse après retour");
    note("reçu : fragment retiré, champ vidé, « Retour » n'affiche plus le reçu (F-04)");
    await page.goto(BASE + "/recu#ref=" + ref + "&code=faux");
    await page.locator('[data-testid="receipt-refused"][data-code="NOT_FOUND"]').waitFor();
    await page.context().close();
  });

  test("U4 — F_SIMPLE_READY : commande avec confirmation explicite → « Commande reçue », ligne en base (390 px)", async () => {
    await scene("F_SIMPLE_READY.activate_first");
    const page = await newPage(VIEWPORTS.mobile);
    await page.goto(BASE + "/famille/chaise-demo");
    // V5 UX-C02 : en haut de page, avant tout défilement, le bouton panier de l'en-tête reste là à 390 px (il ne disparaît qu'en en-tête réduit).
    assert.equal(await page.evaluate(() => scrollY), 0);
    await page.getByTestId("cart-button").waitFor({ state: "visible" });
    // V5, 02 §9.1 (accord EC du 13/12) : le prix unitaire est le grand prix ; à 1, pas de total redondant ; à 2, le sous-total du serveur.
    await quoted(page);
    await page.getByRole("button", { name: "Augmenter la quantité" }).click();
    await page.getByTestId("qty-price").getByText(/Pour 2 : 77,00\s€ HT/).waitFor();
    assert.match((await page.getByTestId("product-price").innerText()).replace(/\s+/g, " ").trim(), /^38,50 ?€ ?HT$/);
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await page.locator('[role="status"]').getByText(/Ajouté au panier/).waitFor();
    await page.goto(BASE + "/commande");
    await page.getByTestId("submit").waitFor();
    await page.locator("#f-organisation_name").fill("STAGING_FIXTURE Collège Exemple");
    await page.locator("#f-contact_name").fill("STAGING_FIXTURE Gestionnaire");
    await page.locator("#f-email").fill("intendance@example.invalid");
    await page.locator("#f-phone").fill("04 00 00 00 00");
    assert.equal(await page.getByTestId("order-confirm").count(), 0, "plus de seconde case de confirmation (Q18-040, mis à jour sans exécution ; gate PC du 23/12)");
    await assertNoHScroll(page, "commande 390");
    await shot(page, "U4-commande-avant-confirmation-mobile");
    await fillOrder(page);
    await page.getByTestId("submit").click();
    await page.getByTestId("result-received").getByRole("heading", { name: "Commande reçue", exact: true }).waitFor();
    const ref = await page.getByTestId("receipt-ref").textContent();
    const row = (await db.query("SELECT status, total_amount FROM site_order WHERE order_ref = $1", [ref])).rows[0];
    assert.deepEqual(row, { status: "RECEIVED", total_amount: "77.00" });
    note(`commande ${ref} persistée (77.00, RECEIVED)`);
    await shot(page, "U4-commande-recue-mobile");
    await page.context().close();
  });

  // Q18-035 (décision Owner), mis à jour sans exécution ; validé au gate PC du 23/12. Avant : refus CART_STALE, bannière, blocage et reconfirmation.
  // Désormais : la commande passe sur la génération servie, montants du serveur (ceux du navigateur ignorés), total serveur affiché, aucune bannière.
  test("U5 — génération changée pendant la commande : commande acceptée au nouveau prix, total serveur affiché, aucune bannière", async () => {
    await scene("F_IDENTITY.activate_gen_a");
    const page = await newPage();
    await page.goto(BASE + "/famille/chaise-pliante?article=PI-000000JVF");
    await quoted(page);
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await page.locator('[role="status"]').getByText(/Ajouté au panier/).waitFor();
    await page.goto(BASE + "/commande");
    await page.getByTestId("submit").waitFor();
    assert.equal(await page.getByTestId("order-confirm").count(), 0, "plus de seconde case de confirmation (Q18-040)");
    await page.locator("#f-organisation_name").fill("STAGING_FIXTURE Mairie");
    await page.locator("#f-contact_name").fill("STAGING_FIXTURE Contact");
    await page.locator("#f-email").fill("achats@example.invalid");
    await page.locator("#f-phone").fill("04 00 00 00 00");
    await fillOrder(page);
    // Nouvelle génération activée par BC2 PENDANT que la page affiche les prix de la génération 1.
    await activateOverHttp(BASE, "F_IDENTITY.activate_gen_b_same_keys");
    await page.getByTestId("submit").click();
    await page.getByTestId("result-received").waitFor();
    assert.equal(await page.getByTestId("cart-generation-changed").count(), 0, "aucune bannière « prix vérifiés »");
    const ref = await page.getByTestId("receipt-ref").textContent();
    const row = (await db.query("SELECT catalogue_sequence::int AS s, total_amount, amounts FROM site_order WHERE order_ref = $1", [ref])).rows[0];
    assert.equal(row.s, 2, "génération servie");
    const shown = (await page.getByTestId("result-received").innerText()).replace(/\s/g, " ");
    const euros = (v) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2 }).format(Number(v)).replace(/\s/g, " ");
    assert.ok(shown.includes(euros(row.total_amount)), `total serveur affiché (${row.total_amount})`);
    await shot(page, "U5-commande-recue-nouveau-prix");
    note(`commande ${ref} reçue sur la génération 2, total serveur ${row.total_amount}`);
    await page.context().close();
  });

  test("U6 — Item retiré/supplanté dans le panier, média manquant, aperçu 503 sur /panier (catalogue devenu UNSAFE)", async () => {
    const page = await newPage();
    await page.goto(BASE + "/famille/chaise-pliante?article=PI-000000JW3");
    await quoted(page);
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await page.locator('[role="status"]').getByText(/Ajouté au panier/).waitFor();
    await activateOverHttp(BASE, "F_IDENTITY.activate_gen_c_tombstones");
    await page.goto(BASE + "/panier");
    await page.locator('[data-testid="line-problem"][data-codes~="ITEM_SUPERSEDED"]').waitFor();
    await page.getByRole("link", { name: /Voir la nouvelle référence PI-000603/ }).waitFor();
    await shot(page, "U6-panier-article-supplante");
    // Média altéré : état neutre « Visuel non disponible » (également imposé par la génération de test).
    const sha = "ac403e49";
    await db.query("UPDATE site_media SET bytes = set_byte(bytes, 29, get_byte(bytes, 29) # 255) WHERE sha256 LIKE $1", [`${sha}%`]);
    // Contexte neuf : le navigateur a gardé en cache (immutable, adressage par contenu) les octets vérifiés plus tôt.
    const fresh = await newPage();
    await fresh.goto(BASE + "/famille/chaise-pliante");
    await fresh.getByTestId("media-missing").first().waitFor();
    await shot(fresh, "U6-fiche-media-manquant");
    await fresh.context().close();
    // Catalogue devenu UNSAFE après chargement du panier : l'aperçu répond 503, la page ne casse pas.
    await page.goto(BASE + "/panier");
    await page.getByTestId("cart-line").first().waitFor();
    await db.query("UPDATE site_active_pointer SET payload_sha256 = $1 WHERE singleton = 1", ["0".repeat(64)]);
    await page.getByLabel(/Quantité pour/).first().fill("2");
    await page.getByTestId("preview-problem").getByText(/Prix momentanément indisponibles/).waitFor();
    await shot(page, "U6-panier-apercu-503");
    const reload = await page.goto(BASE + "/panier");
    assert.equal(reload.status(), 503, "/panier rendu en 503 côté serveur");
    await page.context().close();
  });

  test("U7 — menu Catégories au clavier (Entrée, Échap, retour du focus), zoom 200 % (reflow 720 px), axe-core sur 4 pages, tailles de cible", async () => {
    await scene("F_GMCE_VARIANTS.activate");
    const page = await newPage();
    await page.goto(BASE + "/");
    // V5 (01 UX-C02, en-tête du socle, 9c6f64d3) : le bouton du menu s'appelle « Catalogue » ; ouvert, il montre la liste des univers (des boutons, plus des liens).
    const seq = await tabTo(page, (i) => i.tag === "button" && /^Nos produits$/.test(i.label), 16);
    assertFocusVisible(seq, "menu Catalogue");
    await page.keyboard.press("Enter");
    await page.getByRole("list", { name: "Univers produits" }).getByRole("button", { name: /^STAGING_FIXTURE Signalétique/ }).waitFor({ state: "visible" });
    assert.equal(await page.getByRole("button", { name: "Nos produits", exact: true }).getAttribute("aria-expanded"), "true");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("button", { name: "Nos produits", exact: true }).getAttribute("aria-expanded"), "false");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-expanded")), "false", "focus rendu au bouton");
    note(`menu : Entrée ouvre, Échap ferme, focus rendu au bouton (${seq.length} Tab depuis le haut)`);

    // Zoom 200 % : fenêtre 1440 px à 200 % = 720 px CSS (reflow WCAG 1.4.10) ; aucun défilement horizontal.
    const zoom = await newPage({ width: 720, height: 450 }, { deviceScaleFactor: 2 });
    for (const p of ["/", "/famille/gmce-demo", "/panier", "/devis", "/recherche?q=demo"]) {
      await zoom.goto(BASE + p);
      await zoom.waitForLoadState("networkidle");
      await assertNoHScroll(zoom, `zoom 200 % ${p}`);
    }
    await zoom.goto(BASE + "/famille/gmce-demo");
    await quoted(zoom);
    await shot(zoom, "U7-zoom200-fiche");
    await zoom.context().close();

    // axe-core (CSP contournée POUR L'INJECTION du script d'audit seulement).
    const audit = await newPage(VIEWPORTS.desktop, { bypassCSP: true });
    const results = {};
    const sizes = {};
    await audit.goto(BASE + "/");
    results.accueil = await runAxe(audit, "accueil");
    sizes.accueil = await targetSizes(audit);
    await audit.goto(BASE + "/famille/gmce-demo");
    await quoted(audit);
    results.fiche = await runAxe(audit, "fiche");
    sizes.fiche = await targetSizes(audit);
    await audit.getByRole("button", { name: "Ajouter au panier" }).click();
    await audit.locator('[role="status"]').getByText(/Ajouté au panier/).waitFor();
    await audit.goto(BASE + "/panier");
    await audit.getByTestId("cart-total").getByText(/12,00/).waitFor();
    results.panier = await runAxe(audit, "panier");
    sizes.panier = await targetSizes(audit);
    await audit.goto(BASE + "/devis");
    // /devis ouvert directement : le brouillon de devis est distinct du panier (03 UX-C16) ; la copie du panier est explicite.
    await audit.getByTestId("quote-copy-cart").click();
    await audit.getByRole("heading", { name: "Récapitulatif" }).waitFor();
    await audit.getByTestId("submit").click();
    await audit.getByTestId("error-summary").waitFor();
    results.devis = await runAxe(audit, "devis-erreurs");
    sizes.devis = await targetSizes(audit);
    writeFileSync(path.join(OUT, "target-sizes.json"), JSON.stringify(sizes, null, 2));
    await audit.context().close();
    for (const [k, s] of Object.entries(sizes)) note(`cibles ${k} : ${s.under24.length} < 24 px, ${s.under34.length} entre 24 et 34 px`);
    if (AXE) {
      const serious = Object.entries(results).flatMap(([k, r]) => (r?.violations ?? []).filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${k}:${v.id}`));
      assert.deepEqual(serious, [], "aucune violation axe serious/critical");
    } else note("axe-core NOT_RUN (AXE absent)");
    for (const s of Object.values(sizes)) assert.deepEqual(s.under24, [], "aucune cible < 24 px");
  });

  test("U9 — captures complémentaires (F-10) : recherche 1440/1024/390, 404, 410, avertissement ?article=, devis/commande/reçu à 1024 ; favicon 204", async () => {
    await scene("F_IDENTITY.activate_gen_a", "F_IDENTITY.activate_gen_b_same_keys", "F_IDENTITY.activate_gen_c_tombstones");
    assert.equal((await fetch(BASE + "/favicon.ico")).status, 204, "favicon neutre (F-08)");
    for (const [vp, size] of Object.entries(VIEWPORTS)) {
      const page = await newPage(size);
      await page.goto(BASE + "/recherche?q=chaise");
      await page.waitForLoadState("networkidle");
      await page.getByRole("heading", { name: "Résultats pour « chaise »", exact: true }).waitFor();
      // Ne viser que le résultat visible, pas une copie masquée pendant le rendu de la route.
      await page.locator('main [data-testid="search-count"]:visible').waitFor();
      await assertNoHScroll(page, `recherche ${vp}`);
      await shot(page, `U9-recherche-${vp}`);
      await page.context().close();
    }
    const page = await newPage(VIEWPORTS.laptop);
    assert.equal((await page.goto(BASE + "/famille/inconnue")).status(), 404);
    await shot(page, "U9-404-laptop");
    assert.equal((await page.goto(BASE + "/article/PI-000000JSY")).status(), 410);
    await shot(page, "U9-410-article-retire-laptop");
    await page.goto(BASE + "/famille/chaise-pliante?article=PI-000000JSY");
    await page.getByTestId("article-notice").getByText(/retirée du catalogue/).waitFor();
    await shot(page, "U9-avertissement-reference-retiree-laptop");
    await page.goto(BASE + "/famille/chaise-pliante?article=PI-000000JVF");
    await quoted(page);
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await page.locator('[role="status"]').getByText(/Ajouté au panier/).waitFor();
    await page.goto(BASE + "/devis");
    await page.getByTestId("quote-copy-cart").click();
    await page.getByRole("heading", { name: "Récapitulatif" }).waitFor();
    await assertNoHScroll(page, "devis 1024");
    await shot(page, "U9-devis-laptop");
    await page.goto(BASE + "/commande");
    await page.getByTestId("submit").waitFor();
    await page.locator("#f-organisation_name").fill("STAGING_FIXTURE Mairie");
    await page.locator("#f-contact_name").fill("STAGING_FIXTURE Contact");
    await page.locator("#f-email").fill("achats@example.invalid");
    await page.locator("#f-phone").fill("04 00 00 00 00");
    await fillOrder(page);
    await assertNoHScroll(page, "commande 1024");
    await shot(page, "U9-commande-laptop");
    await page.getByTestId("submit").click();
    await page.getByTestId("result-received").waitFor();
    await shot(page, "U9-commande-recue-laptop");
    const link = await page.getByTestId("receipt-link").textContent();
    await page.goto(link);
    await page.getByTestId("receipt-found").waitFor();
    await page.getByTestId("receipt-total").getByText(/€ HT/).waitFor();
    await assertNoHScroll(page, "reçu 1024");
    await shot(page, "U9-recu-laptop");
    await page.context().close();
  });

  test("U10 — fiche (revue I1 D-03) : la quantité affichée n'est jamais accompagnée du prix ou du total d'une autre quantité", async () => {
    await scene("F_GMCE_VARIANTS.activate");
    const page = await newPage();
    // Aperçu ralenti (réponse réelle du serveur, retenue 250–700 ms) pour élargir la fenêtre où l'ancien code affichait
    // « Pour N » avec le prix et le total de la quantité précédente. Une requête abandonnée par la page est ignorée.
    let calls = 0;
    await page.route("**/api/site/cart/preview", async (route) => {
      const delay = [700, 450, 250][calls++ % 3];
      try {
        const response = await route.fetch();
        await new Promise((r) => setTimeout(r, delay));
        await route.fulfill({ response });
      } catch {
        /* requête abandonnée par la page (nouvelle saisie) */
      }
    });
    await page.goto(BASE + "/famille/gmce-demo?article=PI-000000358");
    await quoted(page);
    // Trace de CHAQUE mutation de l'encadré d'achat : région aria-live ET grand prix (V5, 02 §9.1 : le prix unitaire est le grand prix, la région ne dit que le
    // sous-total au-delà de 1), avec la valeur du champ au même instant.
    await page.evaluate(() => {
      const box = document.querySelector("[data-testid=purchase-box]");
      const el = document.querySelector("[data-testid=qty-price]");
      const input = document.querySelector("#qty-gmce-demo");
      const trace = (window.__qtyTrace = []);
      const flat = (node) => (node ? node.textContent.replace(/\s+/g, " ").trim() : null);
      const rec = () => trace.push({ t: Math.round(performance.now()), input: input.value, state: el.dataset.quoteState ?? null, quote_quantity: el.dataset.quoteQuantity ?? null, busy: el.getAttribute("aria-busy"), text: flat(el), head: flat(document.querySelector("[data-testid=product-price]")) });
      new MutationObserver(rec).observe(box, { subtree: true, childList: true, characterData: true, attributes: true });
      rec();
    });
    const qty = page.getByLabel("Quantité", { exact: true });
    await qty.fill("3");
    await page.waitForTimeout(80);
    await qty.fill("10");
    await page.waitForTimeout(400);
    await qty.fill("7");
    await page.getByTestId("qty-price").getByText(/^Pour 7 : [\d\s,]+\s€/).waitFor();
    await page.getByRole("button", { name: "Augmenter la quantité" }).click();
    await page.getByRole("button", { name: "Augmenter la quantité" }).click();
    await page.getByTestId("qty-price").getByText(/^Pour 9 : [\d\s,]+\s€/).waitFor();
    const trace = await page.evaluate(() => window.__qtyTrace);
    writeFileSync(path.join(OUT, "U10-trace-quantite-prix.json"), JSON.stringify(trace, null, 1));
    const cents = (s) => Number(s.replace(/[^\d]/g, ""));
    let priced = 0;
    let checking = 0;
    const incoherent = [];
    // V5 (02 §9.1) : la région dit « Pour N : <sous-total> » au-delà de 1 ; le prix unitaire est le grand prix (« product-price »), affiché au même instant.
    const PRICED = /^Pour (\d+) : ([\d\s,]+)\s€(?: HT)?$/;
    const HEAD = /^([\d\s,]+)\s€(?: HT)?$/;
    const CHECKING = /^Prix pour (\d+) : vérification…$/;
    // 1. Ce que voit et entend l'utilisateur. Oracle de TEST seulement (aucun calcul de ce genre côté boutique) :
    //    quantité affichée = quantité saisie, et sous-total = quantité × grand prix affiché au même instant.
    for (const r of trace) {
      const m = PRICED.exec(r.text);
      const unit = r.head === null ? null : HEAD.exec(r.head);
      if (CHECKING.test(r.text)) checking += 1;
      if (r.text.includes("€")) assert.match(r.text, PRICED, `prix non vérifié : ${JSON.stringify(r)}`);
      if (r.head !== null) assert.match(r.head, HEAD, `grand prix non vérifié : ${JSON.stringify(r)}`);
      if (!m && !unit) continue;
      priced += 1;
      if (!m) continue;
      const n = Number(m[1]);
      if (String(n) !== r.input || !unit || cents(m[2]) !== n * cents(unit[1])) incoherent.push(r);
    }
    assert.deepEqual(incoherent, [], "prix ou sous-total d'une autre quantité affiché dans la région aria-live ou le grand prix");
    // 2. Marquage : tout prix affiché (sous-total ou grand prix) provient de la réponse à la quantité courante ; « vérification… » est aria-busy.
    for (const r of trace) {
      if (PRICED.test(r.text) || r.head !== null) {
        assert.equal(r.state, "line", `prix sans réponse serveur : ${JSON.stringify(r)}`);
        assert.equal(r.quote_quantity, r.input, `réponse serveur d'une autre quantité : ${JSON.stringify(r)}`);
      }
      const pending = CHECKING.exec(r.text);
      if (pending) {
        assert.equal(pending[1], r.input, `vérification d'une autre quantité : ${JSON.stringify(r)}`);
        assert.equal(r.busy, "true", `aria-busy pendant la vérification : ${JSON.stringify(r)}`);
      }
    }
    note(`U10 : ${trace.length} états de la région aria-live, ${priced} prix affichés tous cohérents, ${checking} états « vérification… », ${calls} aperçus demandés`);
    assert.ok(priced >= 3 && checking >= 3, `trace insuffisante : ${priced} prix, ${checking} vérifications`);
    await page.context().close();
  });

  // U11 et U13 : les invariants de base fiscale vivent désormais dans tests/basis/basis.ui.mjs.

  test("U12 — friction 9 : après un DEVIS le panier est conservé et on peut commander ces mêmes lignes (prix revalidés par le serveur) ; la commande, elle, vide le panier", async () => {
    await scene("F_GMCE_VARIANTS.activate");
    const page = await newPage();
    await page.goto(BASE + "/famille/gmce-demo?article=PI-00000037S");
    await quoted(page);
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await page.locator('[role="status"]').getByText(/Ajouté au panier/).waitFor();
    await page.goto(BASE + "/devis");
    await page.getByTestId("quote-copy-cart").click();
    await page.getByRole("heading", { name: "Récapitulatif" }).waitFor();
    await page.locator("#f-organisation_name").fill("STAGING_FIXTURE Mairie de Test");
    await page.locator("#f-contact_name").fill("STAGING_FIXTURE Contact");
    await page.locator("#f-email").fill("achats@example.invalid");
    await page.locator("#f-phone").fill("04 00 00 00 00");
    await page.getByTestId("submit").click();
    await page.getByTestId("result-received").waitFor();
    const quoteRef = await page.getByTestId("receipt-ref").textContent();
    assert.match(quoteRef, /^QR-[0-9a-f]{32}$/);
    await page.getByTestId("cart-kept").waitFor();
    assert.match(await page.getByTestId("cart-kept").innerText(), /Cette demande de devis n'est pas une commande/);
    assert.match(await page.getByTestId("cart-kept").innerText(), /prix seront vérifiés de nouveau au moment de l'envoi/);
    await shot(page, "U12-devis-recu-panier-conserve");
    const stored = await page.evaluate(() => window.localStorage.length ? JSON.stringify(window.localStorage) : "");
    assert.match(stored, /PI-00000037S/, "la ligne est toujours dans le panier du navigateur");
    assert.ok(!stored.includes(quoteRef), "ni référence ni jeton du devis dans le stockage local");
    await page.getByTestId("order-with-this-cart").click();
    await page.waitForURL(/\/commande$/);
    await page.getByTestId("submit").waitFor();   // Q18-040 : plus de seconde case (mis à jour sans exécution ; gate PC du 23/12)
    assert.equal(await page.getByTestId("cart-line").count(), 1, "la commande reprend la ligne du devis");
    await page.locator("#f-organisation_name").fill("STAGING_FIXTURE Mairie de Test");
    await page.locator("#f-contact_name").fill("STAGING_FIXTURE Contact");
    await page.locator("#f-email").fill("achats@example.invalid");
    await page.locator("#f-phone").fill("04 00 00 00 00");
    await fillOrder(page);
    await page.getByTestId("submit").click();
    await page.getByTestId("result-received").getByRole("heading", { name: "Commande reçue", exact: true }).waitFor();
    const orderRef = await page.getByTestId("receipt-ref").textContent();
    assert.match(orderRef, /^ORD-[0-9a-f]{32}$/);
    assert.equal(await page.getByTestId("cart-kept").count(), 0, "une commande ne propose pas de garder le panier");
    const order = (await db.query("SELECT status, total_amount FROM site_order WHERE order_ref = $1", [orderRef])).rows[0];
    const quote = (await db.query("SELECT status FROM site_quote_request WHERE quote_ref = $1", [quoteRef])).rows[0];
    assert.equal(order.status, "RECEIVED");
    assert.equal(quote.status, "RECEIVED");
    assert.equal((await db.query("SELECT count(*)::int AS n FROM site_order")).rows[0].n, 1, "une seule commande");
    assert.equal((await db.query("SELECT count(*)::int AS n FROM site_quote_request")).rows[0].n, 1, "un seul devis");
    await page.goto(BASE + "/panier");
    await page.getByText(/panier est vide/i).waitFor();
    await page.context().close();
  });

  test("U13 — Prix sur devis (fenêtre rq-) : aucun montant, pas d'« Ajouter au panier », devis demandé directement depuis la fiche, jamais dans les filtres de prix", async () => {
    await scene("F_SELL_WINDOWS.activate");
    await makePoteletQuoteOnly(DB);
    const page = await newPage();
    // Fiche : « Prix sur devis », aucune action d'achat, aucun montant de convention.
    await page.goto(BASE + "/famille/potelet-paliers");
    await page.getByTestId("product-price-quote").getByText("Prix sur devis", { exact: true }).waitFor();
    await page.getByTestId("qty-price").getByText(/Indiquez la quantité et demandez un devis/).waitFor();
    assert.equal(await page.getByTestId("price-quote-only").count(), 0, "une seule formulation : l'étiquette et une phrase");
    assert.equal(await page.getByRole("button", { name: "Ajouter au panier" }).count(), 0, "pas d'ajout au panier");
    assert.doesNotMatch(await page.locator("body").innerText(), /0[,.]01\s*€|\b0[,.]01\b/, "le montant de convention n'est jamais affiché");
    await shot(page, "U13-fiche-prix-sur-devis");
    // Recherche : la carte dit « Sur devis » ; le filtre 0 → 1 € ne la trouve pas.
    await page.goto(BASE + "/recherche?q=potelet");
    await page.getByText("Sur devis", { exact: false }).first().waitFor();
    assert.doesNotMatch(await page.locator("main").innerText(), /0[,.]01/);
    await page.goto(BASE + "/recherche?q=potelet&prix_min=0&prix_max=1");
    await page.getByTestId("search-count").getByText(/^Aucune famille ne correspond/).waitFor();
    // Devis directement depuis la fiche (V5, 03 UX-C16, P0-3) : la configuration va au BROUILLON de devis, jamais au panier ; /devis montre la ligne de la fiche,
    // non chiffrée ; envoi ; ligne priced=false en base. Le panier n'a pas porté ce devis : pas de « panier conservé » (accord EC du 13/12 pour cette réécriture).
    await page.goto(BASE + "/famille/potelet-paliers");
    await page.getByTestId("quote-from-family").click();
    await page.waitForURL(/\/devis$/);
    await page.getByRole("heading", { name: "Récapitulatif" }).waitFor();
    await page.getByTestId("cart-line").getByText("sur devis", { exact: true }).waitFor();
    await page.locator("#f-organisation_name").fill("STAGING_FIXTURE Mairie de Test");
    await page.locator("#f-contact_name").fill("STAGING_FIXTURE Contact");
    await page.locator("#f-email").fill("achats@example.invalid");
    await page.locator("#f-phone").fill("04 00 00 00 00");
    await page.getByTestId("submit").click();
    await page.getByTestId("result-received").waitFor();
    const ref = await page.getByTestId("receipt-ref").textContent();
    assert.equal(await page.getByTestId("cart-kept").count(), 0, "le devis venait de la fiche, pas du panier : pas de « Votre panier est conservé »");
    assert.equal(await page.getByTestId("order-with-this-cart").count(), 0, "pas de « Commander avec ce panier »");
    const row = (await db.query("SELECT l.priced, l.rate_id, l.unit_amount FROM site_quote_line l JOIN site_quote_request q ON q.id = l.quote_id WHERE q.quote_ref = $1", [ref])).rows[0];
    assert.deepEqual(row, { priced: false, rate_id: null, unit_amount: null });
    // Le panier est resté inchangé (vide) : la fiche n'y a rien mis ; rien ne peut être commandé.
    await page.goto(BASE + "/panier");
    await page.getByTestId("cart-empty").waitFor();
    assert.equal(await page.getByTestId("go-order").count(), 0, "rien à commander : le devis n'a pas rempli le panier");
    await page.goto(BASE + "/commande");
    await page.getByTestId("cart-empty").waitFor();
    await shot(page, "U13-commande-panier-vide");
    await page.context().close();
  });

  test("U14 — aucune fiche ne défile en largeur : 8 produits complémentaires, 8 de montée en gamme et 8 similaires (1440 et 390 px)", async () => {
    await scene("F_SELL_WINDOWS.activate");
    const clones = await addCloneFamilies(DB, 32);
    const source = "PF-000000CHM"; // « panneau-paliers »
    const binary = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    const relations = [
      ...clones.slice(0, 4).map((c, n) => ({ source, target: c.key, kind: "LIE", order: n + 1 })),
      ...clones.slice(4, 8).map((c, n) => ({ source, target: c.key, kind: "COMPLEMENTAIRE", order: n + 1 })),
      ...clones.slice(8, 16).map((c, n) => ({ source, target: c.key, kind: "UPSELL", order: n + 1 })),
    ].sort((a, b) => binary(a.source, b.source) || binary(a.kind, b.kind) || a.order - b.order || binary(a.target, b.target)); // ordre canonique exigé par le lecteur
    const publicationId = "77777777-7777-4777-8777-777777777777";
    const file = `${String(1).padStart(12, "0")}-${publicationId}.json`;
    const bytes = Buffer.from(JSON.stringify({ contract_version: "site_content.v1", generation: 1, publication_id: publicationId, catalogue_sequence: null, pages: [], merchandising: relations }, null, 2) + "\n");
    writeFileSync(path.join(CONTENT_DIR, file), bytes);
    writeFileSync(path.join(CONTENT_DIR, file.replace(/\.json$/, ".ready.json")), JSON.stringify({ contract_version: "site_content.v1", generation: 1, publication_id: publicationId, file, sha256: createHash("sha256").update(bytes).digest("hex") }));
    // Titres V5, 02 UX-C11 §11.2 (accord EC du 13/12). « Produits similaires » est un SECOURS (Owner, 53e série ; 02 §11.2 : « S'il n'y a pas d'upsell validé,
    // fallback jusqu'à 8 similaires ») : absent de la fiche qui a 8 « autres gammes » validées ; ses 8 cartes se vérifient sur une fiche sans relation (un clone
    // de la même rubrique). Même règle de largeur sur les deux fiches.
    const pages = [
      ["panneau-paliers", [["Produits complémentaires", "related-h"], ["Autres gammes à découvrir", "upsell-h"]], "8-cartes"],
      [clones.at(-1).slug, [["Produits similaires", "similar-h"]], "8-similaires"],
    ];
    for (const [vp, size] of [["desktop", VIEWPORTS.desktop], ["mobile", VIEWPORTS.mobile]]) {
      const page = await newPage(size);
      for (const [slug, rails, label] of pages) {
        await page.goto(BASE + `/famille/${slug}`);
        for (const [heading, id] of rails) {
          const sectionOf = page.locator(`section[aria-labelledby="${id}"]`);
          await sectionOf.waitFor();
          assert.equal(await sectionOf.getByRole("heading", { name: heading }).count(), 1, `${heading} (${slug}, ${vp})`);
          assert.equal(await sectionOf.locator("[role=region] ul > li").count(), 8, `${heading} : 8 cartes (${slug}, ${vp})`);
          const inner = await sectionOf.locator("[role=region]").evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
          assert.ok(inner.scroll > inner.client, `${heading} : la rangée défile DANS son cadre (${inner.scroll} > ${inner.client}) (${slug}, ${vp})`);
        }
        if (slug === "panneau-paliers") assert.equal(await page.locator('section[aria-labelledby="similar-h"]').count(), 0, `« Produits similaires » absent quand des « autres gammes » sont validées (${vp})`);
        const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, inner: window.innerWidth }));
        assert.ok(widths.doc <= widths.inner, `la page ne défile pas en largeur (${widths.doc} px pour ${widths.inner}) (${slug}, ${vp})`);
        await shot(page, `U14-fiche-${label}-${vp}`);
      }
      await page.context().close();
    }
  });

  test("U15 — sélecteur de variantes à choix épinglés : valeur grisée mais cliquable, recalage dit à voix haute, re-clic qui retire le choix", async () => {
    await scene("F_GMCE_VARIANTS.activate");
    const page = await newPage();
    await page.goto(BASE + "/famille/gmce-demo?article=PI-000000363"); // rouge · M, présélectionnée = pas un choix
    const compat = async (value) => page.locator(`input[type=radio][value="${value}"]`).getAttribute("data-compatible");
    await page.getByTestId("variant-selector").waitFor();
    for (const value of ["rouge", "bleu", "S", "M"]) assert.equal(await compat(value), "true", `${value} disponible tant qu'aucun choix n'est épinglé`);
    // Choix explicite : Taille M. Bleu (qui n'existe pas en M) est grisé.
    await page.locator('label:has(input[value="M"])').click();
    assert.equal(await compat("bleu"), "false");
    assert.equal(await page.locator('input[type=radio][value="bleu"]').isDisabled(), false, "grisé mais cliquable");
    // Clic sur Bleu : recalage sur la variante publiée réelle (bleu · S), dit à voix haute, adresse mise à jour.
    await page.locator('label:has(input[value="bleu"])').click();
    await page.getByTestId("variant-adjusted").getByText(/Autres choix ajustés.*Taille « M » → « S »/).waitFor();
    assert.match(page.url(), /\?article=PI-00000037S$/);
    await page.getByTestId("item-ref").getByText("PI-000103").waitFor();
    assert.equal(await page.locator('input[type=radio][value="bleu"]').isChecked(), true);
    assert.equal(await compat("M"), "false", "Bleu est maintenant le choix : M (absent en bleu) est grisé");
    await shot(page, "U15-selecteur-recale");
    // Re-clic sur le choix : il est retiré, la variante ne bouge pas, tout ce qui existe redevient disponible.
    await page.locator('label:has(input[value="bleu"])').click();
    assert.equal(await compat("M"), "true");
    assert.match(page.url(), /\?article=PI-00000037S$/);
    assert.equal(await page.getByTestId("variant-adjusted").innerText(), "" , "aucune phrase quand rien n'est ajusté");
    await page.context().close();
  });

  test("U17 — famille mixte sans axe « accessoire » : `?article=` de l'accessoire ouvre le produit, l'accessoire déjà coché ; « rv-none » jamais écrit ; un clic ajoute les deux lignes", async () => {
    await scene("F_GMCE_VARIANTS.activate");
    const accessory = await makeGmceMixed(DB);
    const page = await newPage();
    await page.goto(BASE + `/famille/gmce-demo?article=${accessory}`);
    await page.getByTestId("accessory-picker").waitFor();
    assert.deepEqual(await page.locator("[data-testid=variant-selector] fieldset").evaluateAll((els) => els.map((e) => e.getAttribute("data-axis"))), ["couleur", "taille"], "les sélecteurs ne portent que le produit (DA5)");
    assert.equal(await page.locator('input[type=radio][value="Accessoire"]').count(), 0);
    assert.equal(((await page.locator("main").innerText()).toLowerCase()).includes("rv-none"), false, "« rv-none » n'est écrit nulle part sur la fiche");
    const row = page.getByTestId("accessory-row");
    assert.equal(await row.count(), 1);
    assert.equal(await row.getAttribute("data-key"), accessory);
    assert.equal(await row.locator("input[type=checkbox]").isChecked(), true, "l'accessoire de l'adresse est coché");
    assert.match(await row.innerText(), /Accessoire · Rouge/);
    await page.waitForURL((u) => u.searchParams.get("article") !== accessory, { timeout: 5000 }); // l'adresse porte le produit affiché
    await shot(page, "U17-accessoire-coche");
    await page.getByRole("button", { name: "Ajouter au panier (2)" }).click(); // V5, 02 §9.1 : le nombre de lignes entre parenthèses (accord EC du 13/12)
    await page.getByTestId("drawer-line").nth(1).waitFor();
    const lines = await page.getByTestId("drawer-line").allInnerTexts();
    assert.equal(lines.length, 2, "un seul clic : deux lignes dans le panier");
    assert.equal(lines.some((t) => /^Accessoire · Rouge\s+Accessoire de /.test(t)), true, `ligne d'accessoire : son nom, puis « Accessoire de <famille> » : ${lines.join(" | ")}`);
    assert.equal(lines.join(" ").toLowerCase().includes("rv-none"), false, "le panier n'écrit pas l'axe sans valeur");
    await page.context().close();
  });

  const SIX = ["Housse inventée", "Coussin inventé", "Patin inventé", "Barre inventée", "Pied inventé", "Chariot inventé"];
  for (const names of [["Housse inventée", "Coussin inventé"], ["Housse inventée"], SIX]) {
    test(`U17b — DA5 et DA7, ${names.length} accessoire(s) : sélecteurs du produit seul, accessoires en cases sous le produit, total détaillé, un seul bouton qui ajoute toutes les lignes ; « Commander seulement les accessoires » met le produit à 0`, async () => {
      await scene("F_GMCE_VARIANTS.activate");
      const keys = await makeGmceAccessories(DB, names);
      const page = await newPage();
      await page.goto(BASE + "/famille/gmce-demo"); // les accessoires viennent AVANT les produits dans l'ordre des Items
      await page.getByTestId("accessory-picker").waitFor();
      const axes = await page.locator("[data-testid=variant-selector] fieldset").evaluateAll((els) => els.map((e) => e.getAttribute("data-axis")));
      assert.equal(axes.includes("type") || axes.includes("accessoire"), false, `ni « Type », ni « Choix de l'accessoire » : ${axes}`);
      assert.equal(await page.getByTestId("accessory-locked").count(), 0, "plus de sélecteur grisé (110e série remplacée)");
      assert.equal(keys.some((k) => page.url().includes(k)), false, "ouverture sur le produit");
      // V5, 02 UX-C10 (correctif Owner du 13/12, accord EC) : tableau « Accessoires compatibles », TOUS les accessoires, sans « Voir les N ».
      assert.equal(await page.locator("#accessoires-h").innerText(), "Accessoires compatibles");
      const rows = page.getByTestId("accessory-row");
      assert.equal(await rows.count(), names.length, "tous les accessoires, sans plafond");
      assert.equal(await page.getByTestId("accessory-all").count(), 0);
      assert.deepEqual(await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-key"))), keys);
      const texts = await rows.allInnerTexts();
      names.forEach((n, i) => { assert.match(texts[i], new RegExp(n)); assert.match(texts[i], /Réf\. /); });
      const box = rows.first().locator("input[type=checkbox]");
      const qty = rows.first().locator('input[type=text]');
      assert.equal(await box.isChecked(), false);
      assert.equal(await qty.isDisabled(), true, "quantité grisée tant que la case est vide");
      await shot(page, `U17b-${names.length}-fiche-1440`);
      // DA5 : on coche ; la quantité vaut le minimum de commande ; le total détaille les deux lignes ; un seul bouton, qui ajoute les deux.
      await box.check();
      assert.equal(await qty.isEnabled(), true);
      const q = await qty.inputValue();
      assert.match(q, /^\d+$/);
      const summary = page.getByTestId("summary-line");
      await summary.nth(1).waitFor();
      assert.match(await summary.nth(0).innerText(), /^\d+ × /);
      assert.equal(/Produit/.test(await summary.nth(0).innerText()) || /Type/.test(await page.getByTestId("selected-variant").innerText()), false, "« Type : Produit » n'est plus écrit");
      assert.match(await summary.nth(1).innerText(), new RegExp(`^${q} × ${names[0]}`));
      await page.waitForFunction(() => !document.querySelector("[data-testid=summary-total]")?.textContent?.includes("…"));
      assert.match(await page.getByTestId("summary-total").innerText(), /Total[\s\S]*\d/, "le total chiffré par le serveur");
      await shot(page, `U17b-${names.length}-coche-1440`);
      // Sous le minimum de commande de l'accessoire : la ligne le dit, le bouton est grisé, jamais « Sur devis » (relectures -25 et r2).
      await qty.fill("0");
      // Message de la lecture commune des quantités (minimum-quantity.ts, relecture PARCOURS P3) : « Quantité minimale : N » quand le minimum dépasse 1, sinon
      // « entière » (02 UX-C10 : « Minimum : N » seulement si >1). La garde reste : la ligne le dit, le bouton est grisé, jamais « Sur devis ».
      await rows.first().getByTestId("accessory-minimum").getByText(Number(q) > 1 ? `Quantité minimale : ${q}` : /^Saisissez une quantité entière entre 1 et 1\s000\s000\.$/).waitFor();
      assert.equal(await page.getByRole("button", { name: /Ajouter au panier/ }).isDisabled(), true);
      assert.equal((await page.getByTestId("order-summary").innerText()).includes("Sur devis"), false);
      await qty.fill(q);
      assert.equal(await rows.first().getByTestId("accessory-minimum").count(), 0);
      await page.waitForFunction(() => !document.querySelector("[data-testid=summary-total]")?.textContent?.includes("…"));
      await page.getByRole("button", { name: "Ajouter au panier (2)" }).click();
      await page.getByTestId("drawer-line").nth(1).waitFor();
      assert.equal(await page.getByTestId("drawer-line").count(), 2, "un seul clic : deux lignes dans le panier");
      assert.match((await page.getByTestId("drawer-line").allInnerTexts()).join(" | "), new RegExp(`${names[0]}\\s+Accessoire de `), "la ligne d'accessoire porte son nom, puis « Accessoire de <famille> »");
      assert.equal(await page.locator("#tiroir-titre").innerText(), "Mon panier", "avec un accessoire coché, pas de rappel (DA6 seulement pour le produit seul)");
      await page.keyboard.press("Escape");
      await page.getByTestId("cart-drawer").waitFor({ state: "hidden" }).catch(() => {});
      // DA7 : le produit passe à 0, le bouton ne compte plus que l'accessoire, le lien s'inverse.
      await page.getByTestId("accessories-only").getByText("Commander uniquement les accessoires").click(); // V5 : « uniquement »
      assert.equal(await page.locator("#qty-gmce-demo").inputValue(), "0");
      assert.equal(await summary.count(), 1, "produit à 0 : sa ligne est masquée (UX Forge, 08/12)");
      assert.match(await summary.nth(0).innerText(), new RegExp(`^${q} × ${names[0]}`));
      await page.getByRole("button", { name: "Ajouter au panier (1)" }).waitFor();
      assert.equal(await page.getByTestId("accessories-only").innerText(), "Commander aussi ce produit");
      await page.waitForFunction(() => !document.querySelector("[data-testid=summary-total]")?.textContent?.includes("…"));
      await shot(page, `U17b-${names.length}-accessoires-seuls-1440`);
      await page.getByTestId("accessories-only").click();
      assert.notEqual(await page.locator("#qty-gmce-demo").inputValue(), "0", "« Commander aussi ce produit » rend la quantité du produit");
      await page.getByRole("button", { name: "Ajouter au panier (2)" }).waitFor();
      // Décocher : la quantité se grise, le bouton ne compte plus que le produit ; sans accessoire coché, pas de récapitulatif (V5, 02 §9.1).
      await box.uncheck();
      assert.equal(await page.getByTestId("order-summary").count(), 0);
      assert.equal(await qty.isDisabled(), true);
      await page.getByRole("button", { name: "Ajouter au panier (1)" }).waitFor();
      await page.context().close();
    });
  }

  test("U17c — DA6 : le produit ajouté seul ouvre « Ajouté au panier », « Souvent pris avec ce produit », « Ajouter aussi » ; téléphone 390 : un seul bouton, dans l'encadré d'achat, non fixe", async () => {
    await scene("F_GMCE_VARIANTS.activate");
    const names = ["Housse inventée", "Coussin inventé"];
    const keys = await makeGmceAccessories(DB, names);
    const page = await newPage();
    await page.goto(BASE + "/famille/gmce-demo");
    await page.getByTestId("accessory-picker").waitFor();
    await page.getByRole("button", { name: "Ajouter au panier (1)" }).click(); // V5, 02 §9.1 : le nombre de lignes entre parenthèses
    const recall = page.getByTestId("drawer-recall");
    await recall.waitFor();
    assert.equal(await page.locator("#tiroir-titre").innerText(), "Ajouté au panier");
    const added = await page.getByTestId("recall-added").innerText();
    assert.match(added, /\d+ × /);
    assert.equal(/Produit|Accessoire/.test(added), false, `« Type » n'est plus écrit : ${added}`);
    assert.equal(await recall.getByText("Souvent pris avec ce produit").count(), 1);
    const suggestions = page.getByTestId("recall-suggestion");
    assert.deepEqual((await suggestions.allInnerTexts()).map((t) => names.find((n) => t.includes(n))), names);
    await recall.getByRole("link", { name: "Voir le panier complet" }).waitFor();
    await recall.getByTestId("drawer-order").waitFor();
    assert.match(await recall.getByTestId("drawer-order").innerText(), /Finaliser la commande/);
    // Le tiroir est une fenêtre fixe : capture de l'écran visible, pas de la page entière.
    await page.screenshot({ path: path.join(OUT, "U17c-rappel-1440.png") });
    note(`capture ${path.relative(ROOT, path.join(OUT, "U17c-rappel-1440.png"))} (tiroir « Ajouté au panier », 1440×900)`);
    await suggestions.first().getByTestId("recall-add").click();
    await suggestions.first().getByText(new RegExp(`✓ Ajouté : \\d+ × ${names[0]}`)).waitFor();
    await page.keyboard.press("Escape");
    await page.getByTestId("cart-drawer").waitFor({ state: "hidden" }).catch(() => {});
    await page.getByTestId("cart-button").click();
    await page.getByTestId("drawer-line").nth(1).waitFor();
    assert.equal(await page.locator("#tiroir-titre").innerText(), "Mon panier", "le bouton Panier ouvre le panier ordinaire");
    assert.equal(await page.getByTestId("drawer-line").count(), 2, "le produit et l'accessoire ajouté aussi");
    await page.context().close();
    // Téléphone (V5, 01 UX-C01 « pas de bouton fixe recouvrant », accord EC du 13/12) : les blocs s'empilent ; le seul bouton « Ajouter au panier (2) »
    // est dans l'encadré d'achat, sans position fixe ; le total reste dans le récapitulatif de l'encadré.
    const phone = await newPage(VIEWPORTS.mobile);
    await phone.goto(BASE + `/famille/gmce-demo?article=${keys[0]}`);
    await phone.getByTestId("accessory-picker").waitFor();
    const add = phone.getByRole("button", { name: "Ajouter au panier (2)" });
    await add.waitFor();
    assert.equal(await phone.getByRole("button", { name: /Ajouter au panier/ }).count(), 1, "un seul bouton d'ajout");
    assert.equal(await add.evaluate((e) => !!e.closest("[data-testid=purchase-box]")), true, "dans l'encadré d'achat");
    assert.equal(await add.evaluate((e) => { for (let n = e; n; n = n.parentElement) if (["fixed", "sticky"].includes(getComputedStyle(n).position)) return true; return false; }), false, "ni fixe ni collant");
    await phone.waitForFunction(() => !document.querySelector("[data-testid=summary-total]")?.textContent?.includes("…"));
    assert.match(await phone.getByTestId("summary-total").innerText(), /Total[\s\S]*\d/);
    await assertNoHScroll(phone, "fiche à accessoires, 390");
    await shot(phone, "U17c-fiche-390");
    await phone.context().close();
  });

  test("U19 — conditionnements (lots) : valeurs rangées par la vitrine, Unitaire présélectionné, jamais « l'unité » pour un lot, total = prix du lot × quantité, « À partir de » d'une famille à lots seuls", async () => {
    await scene("F_GMCE_VARIANTS.activate");
    const keys = await makeGmcePacks(DB);
    const flat = (s) => s.replace(/\s+/g, " ");
    const page = await newPage();
    await page.goto(BASE + "/famille/gmce-demo");
    await page.getByTestId("variant-selector").waitFor();
    assert.deepEqual(await page.locator("[data-testid=variant-selector] fieldset").evaluateAll((els) => els.map((e) => e.getAttribute("data-axis"))), ["couleur", "taille", "conditionnement"], "l'axe vient en dernier");
    assert.deepEqual(await page.locator('fieldset[data-axis="conditionnement"] input[type=radio]').evaluateAll((els) => els.map((e) => e.value)), ["Unitaire", "Lot de 11", "Lot de 20"], "ordre proposé : sans chiffre, puis le premier entier croissant");
    assert.equal(await page.locator('fieldset[data-axis="conditionnement"] input[value="Unitaire"]').isChecked(), true, "Unitaire présélectionné");
    assert.equal(flat(await page.locator("main").innerText()).toLowerCase().includes("l'unité"), false, "un article de conditionnement ne se dit pas « l'unité »");
    // 5bc430df (« Unitaire » est l'unité, pas un lot) → « Prix unitaire » est affiché à l'unité ; l'interdit reste vérifié sur le lot, plus bas.
    assert.equal(flat(await page.locator("main").innerText()).includes("Prix unitaire"), true);
    await shot(page, "U19-unitaire-presélectionné");
    await page.locator('label:has(input[value="Lot de 11"])').click();
    assert.match(page.url(), new RegExp(`\\?article=${keys.lot10}$`));
    await page.getByTestId("product-price").getByText("110,00").waitFor();
    assert.equal(flat(await page.getByTestId("product-price").innerText()).includes("Lot de 11"), true, "le prix est dit pour le « Lot de 11 »");
    await page.locator("input[id^=qty-]").fill("2");
    await page.getByTestId("qty-price").getByText(/Pour 2 × Lot de 11/).waitFor();
    // V5, 02 §9.1 (accord EC du 13/12, cette assertion seulement) : sous la quantité, le sous-total du serveur ; le prix du lot reste le grand prix, avec « Lot de 11 ».
    // Base fiscale de la fixture gmce-demo : « UNQUALIFIED », donc aucune base écrite (ni « HT »), comme le grand prix ; le montant du serveur au centime reste vérifié.
    assert.match(flat(await page.getByTestId("qty-price").innerText()), /Pour 2 × Lot de 11 : 220,00 €\s*$/);
    assert.match(flat(await page.getByTestId("product-price").innerText()), /110,00.*Lot de 11/);
    assert.equal(flat(await page.locator("main").innerText()).includes("Prix unitaire"), false, "la grille ne dit pas « Prix unitaire »");
    await shot(page, "U19-lot-de-10-quantite-2");
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await page.locator('[role="status"]').getByText(/Ajouté au panier — 2 × .*Conditionnement : Lot de 11, 110,00.*chacun\./).waitFor();
    await page.goto(BASE + "/panier");
    const cart = page.getByTestId("cart-line").first();
    await cart.waitFor();
    await cart.getByText(/220,00/).first().waitFor();
    const cartText = flat(await cart.innerText());
    assert.match(cartText, /Conditionnement : Lot de 11/);
    assert.match(cartText, /220,00 €/, "total de ligne = prix du lot × 2");
    assert.equal(flat(await page.locator("main").innerText()).includes("Prix unitaire"), false, "le panier ne dit pas « Prix unitaire » pour un lot");
    await shot(page, "U19-panier-lot");
    // Famille à lots seuls : le plus petit lot présélectionné, et le « à partir de » dit que c'est le prix d'un lot.
    await page.goto(BASE + "/famille/lots-seuls");
    await page.getByTestId("variant-selector").waitFor();
    assert.equal(await page.locator('fieldset[data-axis="conditionnement"] input[value="Lot de 7"]').isChecked(), true);
    const found = await (await page.request.get(BASE + "/api/site/search?q=lots")).json();
    assert.match(JSON.stringify(found), /À partir de 50,00\s€[^"]*·\sLot de 7/);
    await page.context().close();
  });

  test("U16 — barre des catégories du haut défilable avec indicateurs (1440 px) ; mobile : UNE seule rangée de navigation avant les produits d'une catégorie", async () => {
    await scene("F_SELL_WINDOWS.activate");
    await addRootCategories(DB, 14);
    const page = await newPage(VIEWPORTS.desktop);
    await page.goto(BASE + "/");
    // V5 (spec 01 UX-C02 §2.1 et §2.2) : plus de rangée de catégories dans l'en-tête ; chaque univers est dans le méga-menu « Catalogue ».
    assert.equal(await page.getByTestId("top-categories").count(), 0, "pas de rangée de catégories dans l'en-tête");
    const menu = page.getByTestId("category-menu");
    await menu.getByRole("button", { name: /Nos produits/ }).click();
    const roots = menu.locator('ul[data-level="1"] .mega-root');
    await roots.first().waitFor();
    assert.ok((await roots.count()) >= 14, "les univers ajoutés sont tous dans le menu");
    await shot(page, "U16-mega-menu-univers");
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)), "la page ne défile pas en largeur");
    await page.context().close();

    // V5 (spec 01 §5.1) : la liste de l'univers « Mobilier » (une racine : son adresse seule montre l'atlas, sa liste est à ?produits=1). Mobile : UNE seule
    // rangée, la barre des univers (« Tous les produits » · univers…), où la sous-catégorie suit l'univers courant ; la grille des sous-catégories est masquée.
    await scene("F_SIMPLE_READY.activate_first");
    const mobile = await newPage(VIEWPORTS.mobile);
    await mobile.goto(BASE + "/categorie/mobilier?produits=1");
    const strip = mobile.getByTestId("catstrip");
    await strip.waitFor();
    const labels = await strip.locator("a").allInnerTexts();
    assert.equal(labels[0], "Tous les produits");
    assert.match(labels[1] ?? "", /Mobilier/, "l'univers courant, dans l'ordre publié");
    assert.match(labels[2] ?? "", /Chaises/, "puis sa sous-catégorie, dans la même rangée");
    assert.equal(await mobile.getByTestId("subcategory-pill").count(), 1);
    assert.equal(await mobile.locator('nav[aria-label="Sous-catégories"]').isVisible(), false, "plus de seconde rangée de sous-catégories sur mobile");
    assert.equal(await mobile.getByTestId("category-sidebar").count(), 0, "plus de barre latérale des catégories (V5)");
    await shot(mobile, "U16-categorie-mobile-une-rangee");
    assert.ok((await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)));
    await mobile.context().close();
    // Ordinateur : les sous-catégories restent en liens sous le titre ; la barre des univers ne les répète pas.
    const desktop = await newPage(VIEWPORTS.desktop);
    await desktop.goto(BASE + "/categorie/mobilier?produits=1");
    assert.equal(await desktop.locator('nav[aria-label="Sous-catégories"]').isVisible(), true);
    assert.equal(await desktop.getByTestId("subcategory-pill").isVisible(), false);
    await desktop.context().close();
  });

  test("U8 — aucune erreur console (dont violations CSP) sur l'ensemble du parcours", async () => {
    const filtered = consoleErrors.filter((e) => !/status of 503|status of 404|Failed to load resource/.test(e));
    writeFileSync(path.join(OUT, "console_errors_filtered.txt"), filtered.join("\n") + "\n");
    note(`console : ${consoleErrors.length} erreur(s) brute(s), ${filtered.length} hors ressources 404/503 attendues`);
    assert.deepEqual(filtered, []);
  });

  test("U18 — tous les préparatifs de base ont réactivé le garde d'immutabilité des générations (tgenabled = 'O')", async () => {
    await assertImmutabilityGuardEnabled(DB);
  });
});
