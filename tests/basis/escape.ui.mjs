// Revue f1 — les textes de famille (nom, description courte, description longue) sont TOUJOURS affichés en texte, jamais interprétés comme du HTML : l'écran « Compléter en masse »
// de la Factory enregistre ce qui est saisi (`Courte <b><img src=x onerror=…>`), donc le site ne doit jamais l'exécuter ni l'injecter. Navigateur Chromium, source fixture.
//   PLAYWRIGHT_DIR=<node_modules contenant playwright> CHROMIUM=<exécutable> npm run test:basis:ui   (prérequis : npm run c0:build && next build)
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { BASE, withServer } from "../nav/nav-server.mjs";
import { ESCAPE_FILE, ESCAPE_FIXTURE, HOSTILE, removeEscapeFixture, writeEscapeFixture } from "./basis-fixtures.mjs";
import { load } from "../nav/load-ts.mjs";

const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? "", "/"));
const { chromium } = require("playwright");
const { publicCommerce } = load("lib/site-commerce/public.ts");
/** Conditions de vente publiées que le test sert au navigateur pour afficher le récapitulatif de /commande (aucune base dans cette course) : le document de la suite
 * d'interface (tests/ui/site-setup.mjs, installCommerce), passé par publicCommerce comme le fait GET /api/site/commerce. */
const SERVED_COMMERCE = publicCommerce({
  commerce_sequence: 1, tax_rate: "20.00", delivery_rendez_vous: { label: "Livraison sur rendez-vous", amount_ht: "20.00" },
  payment: { cheque: { label: "Chèque", instructions: "Texte d'attente." }, virement: { label: "Virement", instructions: "Texte d'attente." }, mandat_administratif: { label: "Mandat", instructions: "Texte d'attente." } },
  privacy_notice: { version: "m1", text: "Texte d'attente." }, cgv_version: "c1",
});
let browser;
before(async () => {
  writeEscapeFixture();
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true });
});
after(async () => {
  await browser?.close();
  removeEscapeFixture();
});

/** V5 (02 §9.1) : à 1, la ligne de prix n'écrit plus de sous-total ; on attend le marqueur de la réponse du serveur pour `quantity`, pas un texte (même aide que storefront.ui). */
function quoted(page, quantity = 1) {
  return page.locator(`[data-testid="qty-price"][data-quote-state="line"][data-quote-quantity="${quantity}"]`).waitFor({ state: "attached" });
}

/**
 * Rien n'a été exécuté ni injecté, dans TOUT le document (en-tête, tiroir et pied compris) : ni drapeau posé par un gestionnaire, ni élément ni attribut issu de la charge
 * (<img src=x>, onerror/onload, style, <script>, <style>, <svg onload>, <h1> « titre injecté », <b> du texte, lien ou source javascript:), ni texte DÉSASSEMBLÉ
 * (« Chaise gras », « Longue titre injecté » : ce qu'on lirait si les balises avaient été interprétées). Le relevé est écrit dans le journal (`t.diagnostic`).
 * V5 : le gabarit lui-même écrit des <b> (univers de l'accueil, rubriques, prix des cartes) ; la garde « main b = 0 » visait le gabarit d'avant. Elle compte désormais
 * les seuls <b> venus de la charge : « gras » du nom, ou un <b> vide ou porteur d'<img>/<script>/<svg> (« <b><img …> » du texte court, même si l'<img> était retirée).
 */
async function assertNothingInjected(page, label, t) {
  assert.equal(await page.evaluate(() => window.__pwned), undefined, `${label} : un gestionnaire du texte hostile s'est exécuté`);
  const injected = await page.evaluate(() => ({
    img: document.querySelectorAll("img[src='x'], img[onerror]").length,
    // Le texte hostile figure légitimement DANS les données de rendu de Next (`self.__next_f.push([...])`, une chaîne JSON dont les « < » sont échappés en \u003c) : ce n'est pas du code.
    // Même règle pour le bloc de données structurées « Fil d'Ariane » (S1-A I3, type application/ld+json) : du JSON dont les « < » sont échappés.
    // Est « injecté » tout autre <script> qui porte le texte, ou tout script de données où un « < » n'est pas échappé.
    script: [...document.querySelectorAll("script")].filter((s) => s.textContent.includes("__pwned") && (!(s.textContent.startsWith("self.__next_f") || s.type === "application/ld+json") || /<script|<img|<svg/i.test(s.textContent))).length,
    style: [...document.querySelectorAll("style")].filter((s) => s.textContent.includes("__pwned")).length,
    svg: document.querySelectorAll("svg[onload]").length,
    inlineHandlers: [...document.querySelectorAll("*")].filter((e) => [...e.attributes].some((a) => (/^on/i.test(a.name) || a.name === "style") && String(a.value).includes("__pwned"))).length,
    jsLinks: [...document.querySelectorAll("*")].filter((e) => ["href", "src", "action", "formaction", "xlink:href"].some((n) => (e.getAttribute(n) ?? "").trim().toLowerCase().startsWith("javascript:"))).length,
    bold: [...document.querySelectorAll("b")].filter((b) => b.textContent === "gras" || b.querySelector("img, script, svg") !== null || (b.childElementCount === 0 && b.textContent.trim() === "")).length,
    injectedH1: [...document.querySelectorAll("h1")].filter((h) => h.textContent.includes("titre injecté")).length,
    stripped: (() => {
      const texts = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) if (!["SCRIPT", "STYLE"].includes(walker.currentNode.parentElement?.tagName ?? "")) texts.push(walker.currentNode.data);
      const flat = texts.join("");
      return ["Chaise gras", "Longue titre injecté"].filter((s) => flat.includes(s)).length;
    })(),
  }));
  assert.deepEqual(injected, { img: 0, script: 0, style: 0, svg: 0, inlineHandlers: 0, jsLinks: 0, bold: 0, injectedH1: 0, stripped: 0 }, `${label} : du HTML issu d'un texte de famille a été injecté`);
  t.diagnostic(`injection vérifiée — ${label} : ${JSON.stringify(injected)}`);
}

async function assertShownAsText(page, snippets, label, t) {
  const text = await page.locator("body").innerText();
  for (const snippet of snippets) assert.ok(text.includes(snippet), `${label} : « ${snippet} » doit apparaître littéralement, en texte`);
  t?.diagnostic(`texte hostile lu en clair — ${label} : ${snippets.length} extrait(s)`);
}

describe("textes de famille hostiles — affichés en texte sur toutes les pages qui les portent", () => {
  test("fiche famille, accueil, rubrique, recherche, panier, commande : rien n'est injecté, tout est lisible tel quel", async (t) => {
    await withServer(ESCAPE_FIXTURE, async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR" });
      const page = await ctx.newPage();
      page.on("dialog", async (d) => { await d.dismiss(); throw new Error(`boîte de dialogue ouverte par un texte de famille : ${d.message()}`); });
      await page.goto(`${BASE}/famille/gmce-demo`);
      await quoted(page);
      await assertNothingInjected(page, "fiche", t);
      await assertShownAsText(page, ['Chaise <b>gras</b> & "guillemets" <img src=x', "Courte <b><img src=x", "</p><h1>titre injecté</h1><script>", 'javascript:window.__pwned=\'lien\'', "<svg onload="], "fiche", t);
      assert.ok((await page.title()).includes("<b>gras</b>"), "le titre de l'onglet porte le nom en texte");
      assert.equal((await page.evaluate(() => document.querySelector("h1").innerHTML)).includes("<img"), false, "h1 : pas de balise <img> dans le DOM (le texte est échappé)");
      await page.getByRole("button", { name: "Ajouter au panier" }).click();
      await page.locator('[role="status"]').getByText(/Ajouté au panier/).waitFor();
      // Chaque page porte le nom de la famille : carte « Produits à découvrir » (accueil sans contenu éditorial), carte de la rubrique et des résultats, ligne du panier.
      // « Réseau calme » sert aussi de garde : une requête du site jamais terminée le fait dépasser (corps d'un 503 non lu sur /panier et /commande, 14/12).
      for (const [url, label] of [["/", "accueil"], ["/categorie/signaletique", "rubrique"], ["/recherche?q=Chaise", "recherche"], ["/panier", "panier"]]) {
        await page.goto(BASE + url);
        await page.waitForLoadState("networkidle");
        await assertNothingInjected(page, label, t);
        await assertShownAsText(page, ['Chaise <b>gras</b> & "guillemets"'], label, t);
      }
      // /commande sans base : les conditions de vente ne se chargent pas ; la page le dit, sans récapitulatif (P2-2 PARCOURS, 13/12). Rien n'y est injecté.
      await page.goto(`${BASE}/commande`);
      await page.waitForLoadState("networkidle");
      await page.getByTestId("shop-network").waitFor();
      await assertNothingInjected(page, "commande (conditions en panne)", t);
      // Récapitulatif de /commande : il ne s'affiche qu'avec des conditions de vente publiées. Seule GET /api/site/commerce est servie par le test (SERVED_COMMERCE) ;
      // le panier, l'aperçu des prix et le récapitulatif restent ceux du site. Attente d'un état final : la ligne du récapitulatif qui porte le nom, jamais un délai.
      await page.route("**/api/site/commerce", (route) => route.fulfill({ status: 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(SERVED_COMMERCE) }));
      await page.goto(`${BASE}/commande`);
      await page.waitForLoadState("load");
      await page.getByTestId("cart-line").filter({ hasText: 'Chaise <b>gras</b> & "guillemets"' }).first().waitFor();
      await assertNothingInjected(page, "commande (récapitulatif)", t);
      await assertShownAsText(page, ['Chaise <b>gras</b> & "guillemets"'], "commande (récapitulatif)", t);
      await page.unroute("**/api/site/commerce");
      // La requête de recherche aussi : réfléchie en texte, jamais exécutée.
      await page.goto(`${BASE}/recherche?q=${encodeURIComponent("<img src=x onerror=window.__pwned=1>")}`);
      await assertNothingInjected(page, "recherche réfléchie", t);
      await ctx.close();
    }, { now: "2026-10-20T07:00:00Z", file: ESCAPE_FILE });
  });
});
