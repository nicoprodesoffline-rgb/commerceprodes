import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { accountsEnabled, accountConfig, registration } = require('../.accounts-build/lib/site-accounts/config.js');
const { checkTurnstile } = require('../.accounts-build/lib/site-accounts/turnstile.js');
const { accountLimit, resetAccountLimits } = require('../.accounts-build/lib/site-ratelimit/accounts.js');

test('comptes fermés sauf valeur exacte 1 ; configuration HTTPS hors local', () => {
  for (const value of [undefined, '', '0', 'true', ' 1']) assert.equal(accountsEnabled({ SITE_ACCOUNTS_ENABLED: value }), false);
  assert.equal(accountsEnabled({ SITE_ACCOUNTS_ENABLED: '1' }), true);
  assert.throws(() => accountConfig({}), /CONFIG/);
  assert.throws(() => accountConfig({ SITE_ACCOUNTS_SECRET: 'x'.repeat(40), SITE_PUBLIC_ORIGIN: 'http://shop.example.invalid' }), /CONFIG/);
});
test('inscription : nom, e-mail, mot de passe, téléphone et catégorie requis', () => {
  const input = { name: 'Camille Exemple', email: 'camille@example.invalid', password: 'Une phrase fictive assez longue 123!', phone: '0100000000', customerType: 'collectivite' };
  assert.ok(registration(input));
  for (const key of Object.keys(input)) assert.equal(registration({ ...input, [key]: '' }), null, key);
  assert.equal(registration({ ...input, customerType: 'admin' }), null);
});
test('limites indépendantes : adresse et destination protégée, sans blocage permanent', () => {
  resetAccountLimits();
  const h = new Headers();
  for (let i=0;i<5;i++) assert.equal(accountLimit(h, 'signup', 'camille@example.invalid', {}, 1000), null);
  assert.equal(accountLimit(h, 'signup', 'camille@example.invalid', {}, 1000).status, 429);
  assert.equal(accountLimit(h, 'reset', 'camille@example.invalid', {}, 1000), null);
  assert.equal(accountLimit(h, 'signup', 'camille@example.invalid', {}, 601001), null);
});
test('Turnstile sans clé : éteint et journal unique ; clé partielle : refus', async () => {
  const log=[];
  for(let i=0;i<2;i++) assert.equal(await checkTurnstile({}, '', 'signup', async()=>{throw Error('réseau interdit');}, x=>log.push(x)), true);
  assert.equal(log.length, 1);
  assert.equal(await checkTurnstile({ SITE_TURNSTILE_SECRET_KEY: 'fictive' }, '', 'signup'), false);
});
test('Turnstile valide succès, hôte, action ; panne ou refus : fermé', async () => {
  const env = { SITE_TURNSTILE_SECRET_KEY: 'fictive', SITE_TURNSTILE_SITE_KEY: 'publique-fictive', SITE_PUBLIC_ORIGIN: 'https://shop.example.invalid' };
  const good={success:true, hostname:'shop.example.invalid', action:'signup'};
  for(const body of [good, {...good,success:false}, {...good,hostname:'attacker.example.invalid'}, {...good,action:'reset'}]) {
    assert.equal(await checkTurnstile(env, 'token-fictif', 'signup', async()=>Response.json(body)), body===good);
  }
  assert.equal(await checkTurnstile(env, 'token-fictif', 'signup', async()=>{throw Error('panne');}), false);
});
