// L'en-tête a la même hauteur, et ses gestes la même place, avant et après la révélation de la recherche. « Avant » = sans JavaScript : la suite
// envoyée après coup n'est jamais révélée, on voit la première peinture. Navigateur Chromium sur `next start`, source fixture ; rien n'est écrit.
//   PLAYWRIGHT_DIR=<node_modules contenant playwright> CHROMIUM=<exécutable> node --test tests/ui/entete-recherche.ui.mjs   (prérequis : npm run c0:build && next build)
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { BASE, withServer } from "../nav/nav-server.mjs";

const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? "", "/"));
const { chromium } = require("playwright");

let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true }); });
after(async () => { await browser?.close(); });

async function measure(url, width, javaScriptEnabled) {
  const context = await browser.newContext({ viewport: { width, height: 812 }, locale: "fr-FR", javaScriptEnabled });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "load" });
  if (javaScriptEnabled) await page.locator('header [data-testid="live-search"]').waitFor();
  const box = async (selector) => { const b = await page.locator(selector).boundingBox(); return b && [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
  const seen = {
    header: (await box("header.site-header"))?.[3],
    actions: await box("header .site-head-actions"),
    placeholder: await page.locator('header [data-testid="search-placeholder"]').isVisible(),
    reserved: await page.locator('header [data-testid="search-placeholder"]').count(),
  };
  await context.close();
  return seen;
}

test("en-tête : hauteur et place des gestes inchangées par la révélation de la recherche (/, /faq, /recherche ; 375 et 1280 px)", async () => {
  await withServer("F_GMCE_VARIANTS", async () => {
    let held = 0;
    for (const route of ["/", "/faq", "/recherche"]) for (const width of [375, 1280]) {
      const early = await measure(`${BASE}${route}`, width, false);
      const late = await measure(`${BASE}${route}`, width, true);
      assert.equal(early.header, late.header, `${route} à ${width} px : hauteur avant ${early.header}, après ${late.header}`);
      assert.deepEqual(early.actions, late.actions, `${route} à ${width} px : les gestes ne bougent pas`);
      assert.equal(late.reserved, 0, `${route} à ${width} px : la case réservée a laissé la place à la recherche`);
      assert.equal(early.placeholder, false, "la case réservée ne se voit pas");
      held += early.reserved;
    }
    assert.ok(held > 0, "aucune page n'a envoyé la recherche après coup : le test ne prouverait rien");
  }, { file: "snapshot_s1.json" });
});

// Q18-003 (P3 de relecture) : au doigt il n'y a pas de survol ; une maxime longue doit se lire. Texte inventé de 120 caractères, la borne du contrat, posé dans la page.
const LONG = "Une maxime inventée assez longue pour essayer la ligne du haut sur un petit téléphone, avec des mots courts et ordinaire";

async function tagline(width) {
  const context = await browser.newContext({ viewport: { width, height: 812 }, locale: "fr-FR" });
  const page = await context.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "load" });
  await page.locator('header [data-testid="live-search"]').waitFor();
  const read = () => page.evaluate(() => {
    const el = document.querySelector(".site-tagline"), row = el.closest(".site-utility-row"), style = getComputedStyle(el);
    return { row: row.getBoundingClientRect().height, lines: Math.round(el.getBoundingClientRect().height / parseFloat(style.lineHeight === "normal" ? "16" : style.lineHeight)),
      cut: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1, space: style.whiteSpace, page: document.documentElement.scrollWidth };
  });
  const short = await read();
  await page.evaluate((text) => { document.querySelector(".site-tagline").textContent = text; }, LONG);
  const long = await read();
  await context.close();
  return { short, long };
}

test("maxime longue : entière sur deux lignes au téléphone sans grandir la rangée ; sur ordinateur, toujours une seule ligne", async () => {
  assert.equal(Array.from(LONG).length, 120);
  await withServer("F_GMCE_VARIANTS", async () => {
    const phone = await tagline(375), desk = await tagline(1280);
    assert.deepEqual([phone.long.cut, phone.long.lines, phone.long.row, phone.long.page], [false, 2, phone.short.row, 375], JSON.stringify(phone));
    assert.deepEqual([desk.long.space, desk.long.lines, desk.long.row, desk.long.page], ["nowrap", 1, desk.short.row, 1280], JSON.stringify(desk));
  }, { file: "snapshot_s1.json" });
});
