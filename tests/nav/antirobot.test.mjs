// Q18-033 / Q18-049, côté écran : le jeton n'entre pas dans la clé d'envoi ; les deux formulaires affichent le défi seulement quand les clés sont posées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./load-ts.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("un nouveau jeton ne change pas la clé d'envoi : réponse perdue puis réessai = même demande", async () => {
  const sent = [];
  globalThis.window = { sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  const { Submitter } = load("components/checkout/submit.ts", { "@/components/site/api": { newIdempotencyKey: (() => { let n = 0; return () => `cle-${++n}-essai`; })(), postJson: async (_p, body) => { sent.push(body); return { network: true }; } } });
  const s = new Submitter();
  await s.send("/api/site/message", null, { message: "Bonjour", turnstile_token: "un" });
  await s.send("/api/site/message", null, { message: "Bonjour", turnstile_token: "deux" });
  delete globalThis.window;
  assert.equal(sent[0].extras.idempotency_key, sent[1].extras.idempotency_key);
  assert.equal(sent[1].extras.turnstile_token, "deux", "le jeton neuf part bien");
});

test("clé publique transmise aux formulaires seulement si les deux clés sont posées ; défi avec une action par formulaire ; refus lisible", () => {
  const { turnstileSiteKey } = load("lib/site-accounts/turnstile.ts", { "./config": {} });
  assert.equal(turnstileSiteKey({}), "");
  assert.equal(turnstileSiteKey({ SITE_TURNSTILE_SITE_KEY: "publique" }), "");
  assert.equal(turnstileSiteKey({ SITE_TURNSTILE_SITE_KEY: "publique", SITE_TURNSTILE_SECRET_KEY: "factice" }), "publique");
  for (const [page, form, action] of [["app/devis/page.tsx", "components/checkout/quote-flow.tsx", "quote"], ["app/contact/page.tsx", "components/contact/message-form.tsx", "contact"]]) {
    assert.match(read(page), /turnstileSiteKey\(process\.env\)/, page);
    assert.match(read(form), new RegExp(`<Turnstile [^>]*action="${action}"`), form);
    assert.match(read(form), /turnstile_token/, form);
  }
  assert.match(read("components/site/codes.ts"), /CHALLENGE_REFUSED:/);
  assert.match(read("proxy.ts"), /const challenge = !!process\.env\.SITE_TURNSTILE_SITE_KEY && !!process\.env\.SITE_TURNSTILE_SECRET_KEY;/);
});
