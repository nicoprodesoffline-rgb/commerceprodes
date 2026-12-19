// CAT-07 — recette navigateur (Playwright + Chromium déjà présents localement, aucun téléchargement) du menu
// catégories, du fil d'Ariane et des pages catégorie sur des documents C0 à 2, 3 et 4+ niveaux.
//   npm run c0:build && npx next build   (une fois)
//   PLAYWRIGHT_DIR=<dossier node_modules contenant playwright> [CHROMIUM=<exécutable>] [NAV_OUT=<dossier captures>] \
//     npm run test:nav:ui
// CHROMIUM : Playwright 1.61.1 cherche le build 1228 ; s'il manque au cache, pointer un Chrome/Chromium déjà installé
//   (ex. ~/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing).
// Un `next start` par scénario sur $NAV_PORT (défaut 3120), lancé et tué (son PID seulement) par ce script.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { removeNavFixtures, writeNavFixtures } from "./nav-fixtures.mjs";
import { BASE, get, withServer } from "./nav-server.mjs";

const OUT = process.env.NAV_OUT ? path.resolve(process.env.NAV_OUT) : null;
if (OUT) mkdirSync(OUT, { recursive: true });
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? "", "/"));
const { chromium } = require("playwright");
const VIEWPORTS = { "375": { width: 375, height: 800 }, "768": { width: 768, height: 900 }, "1280": { width: 1280, height: 900 } };

let browser;
before(async () => {
  writeNavFixtures();
  browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
});
after(async () => {
  await browser?.close();
  removeNavFixtures();
});

async function page(vp) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp] });
  const p = await ctx.newPage();
  return { p, close: () => ctx.close() };
}
const shot = async (p, name) => {
  if (OUT) await p.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
};
const crumbs = (p) => p.$$eval('nav[aria-label="Fil d\'Ariane"] li', (lis) => lis.map((li) => li.textContent.replace(/^\//, "").trim()));
// V5 (spec 01 UX-C02 §2.2) : bouton « Catalogue » ; univers en boutons, chacun avec son lien « Voir tout l'univers » ; lien « Tout le catalogue » vers l’atlas /catalogue.
const TRIGGER = 'button[aria-controls]:has-text("Nos produits")';
const openMenu = async (p) => {
  await p.click(TRIGGER);
  await p.waitForSelector('[data-testid="category-menu"] ul[data-level="1"]', { state: "visible" });
};
const menuKeys = (p) => p.$$eval('[data-testid="category-menu"] a[href^="/categorie/"]', (as) => [...new Set(as.map((a) => a.getAttribute("href").replace("/categorie/", "")))]);
const menuFocusables = (p) => p.locator('[data-testid="category-menu"] .mega-panel').evaluate((panel) => [...panel.querySelectorAll("a,button,input")].filter((e) => e.getClientRects().length > 0).length);
const menuLevels = (p) => p.$$eval('[data-testid="category-menu"] ul[data-level]', (us) => [...new Set(us.map((u) => u.getAttribute("data-level")))].sort());

describe("2 niveaux", () => {
  test("menu, rubrique vide masquée mais servie, fil d'Ariane, responsive", async () => {
    await withServer("F_NAV_L2", async () => {
      for (const vp of Object.keys(VIEWPORTS)) {
        const { p, close } = await page(vp);
        try {
          await p.goto(BASE + "/");
          await openMenu(p);
          assert.deepEqual(await menuKeys(p), ["mobilier", "mobilier-chaises", "signaletique"], `${vp}px : « vide » (aucune famille) est absente du menu`);
          assert.deepEqual(await menuLevels(p), ["1", "2"], `${vp}px : 2 niveaux`);
          const box = await p.locator('[data-testid="category-menu"] ul[data-level="1"]').first().boundingBox();
          assert.ok(box.x >= 0 && box.x + box.width <= VIEWPORTS[vp].width, `${vp}px : le panneau tient dans la fenêtre`);
          assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${vp}px : pas de défilement horizontal`);
          await shot(p, `l2-menu-${vp}`);
          await p.goto(BASE + "/categorie/mobilier-chaises");
          assert.deepEqual(await crumbs(p), ["Accueil", "Mobilier", "Chaises"], `${vp}px : fil d'Ariane`);
          assert.equal(await p.getAttribute('nav[aria-label="Fil d\'Ariane"] [aria-current="page"]', "aria-current"), "page");
        } finally {
          await close();
        }
      }
      const vide = await get("/categorie/vide");
      assert.equal(vide.status, 200, "une rubrique vide répond (lien externe non cassé)");
      assert.match(vide.text, /Aucune famille/);
    });
  });
});

describe("3 niveaux", () => {
  test("menu à 3 niveaux, enfant vide masqué, fil d'Ariane à 3 maillons, clavier", async () => {
    await withServer("F_NAV_L3", async () => {
      for (const vp of Object.keys(VIEWPORTS)) {
        const { p, close } = await page(vp);
        try {
          await p.goto(BASE + "/");
          await openMenu(p);
          assert.deepEqual(await menuLevels(p), ["1", "2", "3"], `${vp}px : 3 niveaux`);
          const keys = await menuKeys(p);
          assert.ok(keys.includes("mobilier-chaises-bureau") && !keys.includes("mobilier-chaises-vide"), `${vp}px : niveau 3 présent, niveau 3 vide masqué`);
          assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${vp}px : pas de défilement horizontal`);
          await shot(p, `l3-menu-${vp}`);
          await p.goto(BASE + "/categorie/mobilier-chaises-bureau");
          assert.deepEqual(await crumbs(p), ["Accueil", "Mobilier", "Chaises", "Chaises de bureau"], `${vp}px : fil d'Ariane`);
          await shot(p, `l3-page-${vp}`);
        } finally {
          await close();
        }
      }
      const { p, close } = await page("1280");
      try {
        // Clavier : Entrée ouvre, Tab entre dans le panneau (recherche des rubriques, fermer, univers, puis le groupe ouvert), Échap ferme et rend
        // le focus au bouton, Tab hors du menu ferme (V5, spec 01 UX-C02 §2.2).
        await p.goto(BASE + "/");
        const button = p.locator(TRIGGER);
        await button.focus();
        assert.equal(await button.getAttribute("aria-expanded"), "false");
        await p.keyboard.press("Enter");
        assert.equal(await button.getAttribute("aria-expanded"), "true");
        await p.keyboard.press("Tab");
        assert.equal(await p.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Rechercher dans les rubriques", "premier Tab : recherche des rubriques");
        await p.keyboard.press("Tab");
        assert.equal(await p.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Fermer le menu Nos produits", "puis le bouton de fermeture, nommé");
        await p.keyboard.press("Tab");
        assert.deepEqual(await p.evaluate(() => [document.activeElement?.classList.contains("mega-root"), document.activeElement?.getAttribute("aria-expanded")]), [true, "true"], "puis le premier univers, ouvert et annoncé (aria-expanded)");
        assert.match(await p.evaluate(() => document.activeElement?.textContent ?? ""), /Mobilier/, "premier univers : Mobilier");
        for (let i = 0; i < 20 && !(await p.evaluate(() => document.activeElement?.getAttribute("href")?.startsWith("/categorie/"))); i++) await p.keyboard.press("Tab");
        assert.equal(await p.evaluate(() => document.activeElement?.getAttribute("href")), "/categorie/mobilier", "premier lien du groupe : tout l'univers Mobilier");
        await p.keyboard.press("Tab");
        assert.equal(await p.evaluate(() => document.activeElement?.getAttribute("href")), "/categorie/mobilier-chaises", "ordre de lecture = ordre visuel");
        await p.keyboard.press("Escape");
        assert.equal(await button.getAttribute("aria-expanded"), "false");
        assert.equal(await p.evaluate(() => document.activeElement?.getAttribute("aria-controls") !== null), true, "focus rendu au bouton");
        await p.keyboard.press("Space");
        assert.equal(await button.getAttribute("aria-expanded"), "true", "Espace ouvre");
        const n = await menuFocusables(p);
        for (let i = 0; i < n + 1; i++) await p.keyboard.press("Tab");
        assert.equal(await button.getAttribute("aria-expanded"), "false", "le focus quitte le menu : il se ferme");
        await shot(p, "l3-clavier");
        // Souris : un clic sur la marge intérieure, le bord ou la barre de défilement du panneau ne le ferme pas
        // (le focus part sans destinataire : relatedTarget nul), un clic en dehors le ferme.
        await p.keyboard.press("Shift+Tab");
        await p.goto(BASE + "/");
        await openMenu(p);
        const panel = await p.locator('[data-testid="category-menu"] ul[data-level="1"]').first().evaluateHandle((ul) => ul.closest(".mega-panel"));
        // La hauteur du panneau suit le groupe affiché (un clic à gauche choisit un autre univers) : la boîte est remesurée avant CHAQUE clic, et le
        // point visé doit être dans le panneau, sinon le clic serait un clic « en dehors ».
        let box;
        let inertes = 0;
        for (const at of [(b) => [6, b.height / 2], (b) => [b.width / 2, 6], (b) => [b.width - 6, b.height / 2], (b) => [b.width / 2, b.height - 6]]) {
          box = await panel.asElement().boundingBox();
          const [dx, dy] = at(box);
          assert.ok(await panel.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), [box.x + dx, box.y + dy]), `point (${Math.round(dx)},${Math.round(dy)}) dans le panneau`);
          if (await panel.evaluate((el, [x, y]) => !document.elementFromPoint(x, y).closest("a,button,input,select,textarea,[role=button]"), [box.x + dx, box.y + dy])) inertes += 1;
          await p.mouse.click(box.x + dx, box.y + dy);
          assert.equal(await button.getAttribute("aria-expanded"), "true", `clic sur la marge (${Math.round(dx)},${Math.round(dy)}) : le menu reste ouvert`);
        }
        assert.ok(inertes >= 2, `au moins deux clics de marge sur une zone non interactive (${inertes})`);
        await p.mouse.click(5, 600);
        assert.equal(await button.getAttribute("aria-expanded"), "false", "un clic en dehors ferme le menu");
        // Toucher (mobile, 375 px) : le focus quitte le bouton APRÈS le pointerup ; un tap sur la marge gauche du panneau ne ferme pas
        // le menu, un tap hors du menu le ferme.
        const touch = await browser.newContext({ viewport: VIEWPORTS["375"], hasTouch: true, isMobile: true });
        try {
          const tp = await touch.newPage();
          await tp.goto(BASE + "/");
          const tbutton = tp.locator(TRIGGER);
          await tbutton.tap();
          await tp.waitForSelector('[data-testid="category-menu"] ul[data-level="1"]', { state: "visible" });
          const tpanel = await tp.locator('[data-testid="category-menu"] ul[data-level="1"]').first().evaluateHandle((ul) => ul.closest(".mega-panel"));
          // Au doigt, le navigateur attribue un appui à la cible voisine (ajustement tactile) : un point n'est une « marge » que dans le panneau et à 24 px au moins
          // de tout lien, bouton ou champ. Le panneau peut bouger ou changer de hauteur : les points sont cherchés à nouveau avant CHAQUE appui.
          const margins = () => tpanel.evaluate((panel) => {
            const box = panel.getBoundingClientRect();
            const targets = [...panel.querySelectorAll("a,button,input")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
            const clear = (x, y) => targets.every((r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) >= 24);
            const points = [];
            for (let y = box.top + 4; y < Math.min(box.bottom, innerHeight) - 3; y += 6) {
              for (let x = box.left + 4; x < box.right - 3; x += 6) {
                const hit = document.elementFromPoint(x, y);
                if (hit && panel.contains(hit) && clear(x, y) && points.every((q) => Math.hypot(q[0] - x, q[1] - y) >= 48)) points.push([x, y]);
              }
            }
            return points;
          });
          let tapped = 0;
          for (let i = 0; i < 4; i += 1) {
            const points = await margins();
            if (points.length <= i) break;
            const [x, y] = points[i];
            tapped += 1;
            await tp.touchscreen.tap(x, y);
            await tp.waitForTimeout(150);
            assert.equal(await tbutton.getAttribute("aria-expanded"), "true", `tap sur la marge (${Math.round(x)},${Math.round(y)}) : le menu reste ouvert`);
          }
          assert.ok(tapped >= 2, "au moins deux zones non interactives du panneau ont été touchées");
          await tp.touchscreen.tap(20, 700);
          await tp.waitForTimeout(150);
          assert.equal(await tbutton.getAttribute("aria-expanded"), "false", "un tap hors du menu le ferme");
        } finally {
          await touch.close();
        }
      } finally {
        await close();
      }
    });
  });
});

describe("4 niveaux et plus", () => {
  test("niveau 4+ ni menu, ni page, ni maillon ; familles rattachées au niveau 3", async () => {
    await withServer("F_NAV_L4", async () => {
      for (const vp of Object.keys(VIEWPORTS)) {
        const { p, close } = await page(vp);
        try {
          await p.goto(BASE + "/");
          await openMenu(p);
          assert.deepEqual(await menuLevels(p), ["1", "2", "3"], `${vp}px : jamais plus de 3 niveaux`);
          const keys = await menuKeys(p);
          assert.ok(!keys.some((k) => k.includes("roulettes")), `${vp}px : aucune rubrique de niveau 4+ dans le menu`);
          await shot(p, `l4-menu-${vp}`);
          // famille-full-2 est classée au niveau 4 : son fil d'Ariane s'arrête au niveau 3.
          await p.goto(BASE + "/famille/famille-full-2");
          assert.deepEqual((await crumbs(p)).slice(0, -1), ["Accueil", "Mobilier", "Chaises", "Chaises de bureau"], `${vp}px : fil d'Ariane de la famille`);
          await p.goto(BASE + "/categorie/mobilier-chaises-bureau");
          const cards = await p.$$eval('a[href^="/famille/"]', (as) => [...new Set(as.map((a) => a.getAttribute("href")))]);
          assert.ok(cards.includes("/famille/famille-full-1") && cards.includes("/famille/famille-full-2"), `${vp}px : la famille du niveau 4 est rattachée au niveau 3`);
        } finally {
          await close();
        }
      }
      for (const k of ["mobilier-chaises-bureau-roulettes", "mobilier-chaises-bureau-roulettes-xl"]) assert.equal((await get(`/categorie/${k}`)).status, 404, `${k} : pas de page`);
      assert.equal((await get("/categorie/mobilier-chaises-bureau")).status, 200);
      // famille-full-4 : secondaire au niveau 5 -> « Également dans » pointe le niveau 3, jamais le niveau 5.
      const fiche = await get("/famille/famille-full-4");
      assert.ok(!fiche.text.includes("roulettes"), "aucun lien vers un niveau 4+");
      assert.match(fiche.text, /href="\/categorie\/mobilier-chaises-bureau"/);
    });
  });
});

describe("aucune fuite, aucune rubrique non validée", () => {
  test("le HTML ne porte ni champ DTO interne ni rubrique hors DTO", async () => {
    await withServer("F_NAV_L3", async () => {
      for (const p of ["/", "/categorie/mobilier", "/categorie/mobilier-chaises-bureau", "/famille/famille-full-1"]) {
        const { status, text } = await get(p);
        assert.equal(status, 200, p);
        for (const forbidden of ["parent_category_key", "secondary_category_keys", "primary_category_key", "rubrique-non-validee", "price_public", "buy_price"]) {
          assert.ok(!text.includes(forbidden), `${p} ne contient pas « ${forbidden} »`);
        }
      }
      assert.equal((await get("/categorie/rubrique-non-validee")).status, 404);
    });
  });
});
