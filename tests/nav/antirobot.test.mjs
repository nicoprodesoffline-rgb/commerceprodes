// Q18-033 / Q18-049, côté écran : les deux formulaires affichent le défi seulement quand les clés sont posées (la clé d'envoi est jugée dans submit-key.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./load-ts.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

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
