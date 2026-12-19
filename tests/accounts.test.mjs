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
test('Turnstile sans clé : éteint et journal unique', async () => {
  const log=[];
  for(let i=0;i<2;i++) assert.equal(await checkTurnstile({}, '', 'signup', async()=>{throw Error('réseau interdit');}, x=>log.push(x)), true);
  assert.equal(log.length, 1);
});
test('Turnstile clé partielle : refus et journal explicite une seule fois', async () => {
  const log=[];
  for(const env of [{SITE_TURNSTILE_SECRET_KEY:'fictive'}, {SITE_TURNSTILE_SITE_KEY:'publique-fictive'}]) {
    for(const action of ['signup','reset']) assert.equal(await checkTurnstile(env, 'token-fictif', action, async()=>{throw Error('réseau interdit');}, x=>log.push(x)), false);
  }
  assert.deepEqual(log, ["Turnstile : une seule des deux clés est posée ; création de compte, accès perdu, devis et contact refusés jusqu'à ce que les deux soient posées"]);
});
test('Turnstile valide succès, hôte, action ; panne ou refus : fermé', async () => {
  const env = { SITE_TURNSTILE_SECRET_KEY: 'fictive', SITE_TURNSTILE_SITE_KEY: 'publique-fictive', SITE_PUBLIC_ORIGIN: 'https://shop.example.invalid' };
  const good={success:true, hostname:'shop.example.invalid', action:'signup'};
  for(const body of [good, {...good,success:false}, {...good,hostname:'attacker.example.invalid'}, {...good,action:'reset'}]) {
    assert.equal(await checkTurnstile(env, 'token-fictif', 'signup', async()=>Response.json(body)), body===good);
  }
  assert.equal(await checkTurnstile(env, 'token-fictif', 'signup', async()=>{throw Error('panne');}), false);
});

// Cercle C, étape 7 (EC, 29/11) : les textes des messages du compte viennent du document site_commerce.v2 actif ; sinon ceux du site.
const { accountText, BUILTIN } = require('../.accounts-build/lib/site-accounts/texts.js');
test('textes du compte : site_commerce.v2 actif, sinon les textes du site ; deuxième preuve toujours du site', () => {
  const link = 'https://shop.example.invalid/compte/confirmation#token=FICTIF';
  const builtin = accountText(null, 'confirm', link);
  assert.equal(builtin.subject, 'Confirmez votre compte PRODES');
  assert.equal(builtin.body, `Confirmez votre adresse e-mail en ouvrant ce lien puis en validant le formulaire :\n${link}\n\nCe lien est utilisable une seule fois pendant 15 minutes à partir de l'écriture de ce message. Un nouveau lien remplace le précédent. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.`);
  assert.deepEqual(accountText({ contract_version: 'site_commerce.v1' }, 'reset', link), accountText(null, 'reset', link), 'document v1 : textes du site');
  const v2 = { contract_version: 'site_commerce.v2', account_messages: {
    confirm: { subject: 'Confirmez (essai)', body: 'Ouvrez {lien}, puis encore {lien}.' },
    reset: { subject: 'Accès (essai)', body: 'Nouveau mot de passe : {lien}' },
    erased: { subject: 'Effacé (essai)', body: 'Effacé.' } } };
  assert.deepEqual(accountText(v2, 'confirm', link), { subject: 'Confirmez (essai)', body: `Ouvrez ${link}, puis encore ${link}.` });
  assert.deepEqual(accountText(v2, 'reset', '$&$1'), { subject: 'Accès (essai)', body: 'Nouveau mot de passe : $&$1' }, 'le lien est recopié tel quel');
  assert.deepEqual(accountText(v2, 'two_factor_changed', null), { subject: BUILTIN.two_factor_changed.subject, body: BUILTIN.two_factor_changed.body });
  assert.doesNotMatch(accountText(v2, 'confirm', link).body, /\{lien\}/);
});
