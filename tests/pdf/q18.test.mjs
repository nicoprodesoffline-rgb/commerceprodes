// Retours Q18-014 (bloc légal) et Q18-015 (image du PDF). Données inventées, aucune base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { ROOT, hooks, input, png } from './helpers.mjs';
// Chargé avant les crochets de l’aide : ils réécriraient ses imports internes.
const sharp = createRequire(import.meta.url)('sharp'); // déjà fourni par Next, comme dans fixture.mjs.
hooks();
const { buildFamilyPdf } = await import('../../lib/site-pdf/render.ts');
const { printablePhoto } = await import('../../lib/site-pdf/photo.ts');
const { fingerprint } = await import('../../lib/site-pdf/model.ts');
const text = (bytes) => { const r = spawnSync('pdftotext', ['-layout', '-', '-'], { input: bytes }); assert.equal(r.status, 0); return r.stdout.toString(); };

test('Q18-015 : une vignette WebP (le format des vignettes de la Factory) est imprimée, convertie en JPEG', async () => {
  const webp = await sharp(png(400, 300)).webp().toBuffer();
  const photo = printablePhoto({ sha256: 'vignette', mime: 'image/webp', size: webp.length }, async () => webp);
  assert.equal(photo.mime, 'image/jpeg');
  assert.equal(photo.sha256, 'vignette', 'l’empreinte reste celle de la vignette publiée');
  const d = input(); d.photos = [photo];
  const r = await buildFamilyPdf(d);
  assert.deepEqual(r.photoShas, ['vignette']);
  assert.deepEqual(r.skipped, []);
});

test('Q18-015 : JPEG et PNG passent tels quels ; une vignette illisible ou d’un autre format est écartée sans casser la fiche', async () => {
  const bytes = png(40, 30);
  assert.equal(await printablePhoto({ sha256: 'p', mime: 'image/png', size: 1 }, async () => bytes).load(), bytes);
  const broken = printablePhoto({ sha256: 'x', mime: 'image/webp', size: 1 }, async () => Buffer.from('pas une image'));
  assert.equal(await broken.load(), null);
  assert.equal(await printablePhoto({ sha256: 'y', mime: 'image/webp', size: 1 }, async () => null).load(), null);
  assert.equal(printablePhoto({ sha256: 'g', mime: 'image/gif', size: 1 }, async () => bytes).mime, 'image/gif');
  assert.match(readFileSync(`${ROOT}/lib/site-pdf/source.ts`, 'utf8'), /printablePhoto\(/, 'la fiche servie passe par cette préparation');
});

test('Q18-015 : sharp absent ou conversion en échec : la fiche sort sans image et le journal ne dit que le code', async (t) => {
  const webp = await sharp(png(400, 300)).webp().toBuffer();
  const cases = [
    ['PHOTO_CONVERTER_UNAVAILABLE', async () => webp, () => Promise.reject(new Error('Cannot find module chemin/interne'))],
    ['PHOTO_CONVERSION_FAILED', async () => Buffer.from('pas une image'), undefined],
  ];
  for (const [code, read, loader] of cases) {
    const logged = [];
    const spy = t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
    const d = input(); d.photos = [printablePhoto({ sha256: 'vignette', mime: 'image/webp', size: webp.length }, read, loader)];
    const r = await buildFamilyPdf(d);
    spy.mock.restore();
    assert.equal(r.bytes.subarray(0, 4).toString(), '%PDF', code);
    assert.deepEqual(r.photoShas, []);
    assert.deepEqual(r.skipped, [{ sha256: 'vignette', code: 'MEDIA_MISSING' }], 'ce code n’est pas gardé en cache : retenté ensuite');
    assert.deepEqual(logged, [`[site-pdf] ${code}`]);
  }
});

test('Q18-014 : « Informations légales » ne s’imprime que depuis sa propre donnée ; la mise en forme du réglage « coordonnées » n’a aucun sens caché', async () => {
  const d = input(); d.layout.contact = 'Contact Exemple\n\nMention Exemple';
  const without = text((await buildFamilyPdf(d)).bytes);
  assert.doesNotMatch(without, /Informations légales/);
  assert.match(without, /Contact Exemple\s*\n\s*Mention Exemple/, 'les lignes du réglage sont gardées dans le pied, sans autre sens');
  for (const empty of [null, '', '   ']) assert.doesNotMatch(text((await buildFamilyPdf({ ...d, legal: empty })).bytes), /Informations légales/);
  const out = text((await buildFamilyPdf({ ...d, legal: 'Société Exemple au capital inventé\nRCS Exemple 000' })).bytes);
  const legal = out.indexOf('Informations légales');
  assert.ok(legal > out.indexOf('Description Exemple'), 'après le corps de la fiche');
  assert.ok(out.indexOf('Société Exemple au capital inventé') > legal && out.indexOf('RCS Exemple 000') > legal);
  assert.notEqual(fingerprint({ ...d, legal: 'A' }, []), fingerprint({ ...d, legal: 'B' }, []), 'un bloc changé refait la fiche');
  assert.equal(fingerprint({ ...d, legal: null }, []), fingerprint(d, []), 'sans la donnée, les fiches gardées restent valables');
});

test('Q18-014 : des fins de ligne « CR LF » dans le bloc légal ne s’impriment pas comme des « ? »', async () => {
  const out = text((await buildFamilyPdf({ ...input(), legal: 'Société Exemple\r\nRCS Exemple 000' })).bytes);
  assert.ok(out.includes('Société Exemple') && out.includes('RCS Exemple 000'));
  assert.doesNotMatch(out, /Exemple\?/);
});
