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

test('Q18-014 : après une ligne vide du réglage, le reste est le bloc légal, imprimé en fin de fiche ; les coordonnées restent en pied', async () => {
  const d = input();
  d.layout.contact = 'Téléphone Exemple 00 00\ncontact@exemple.invalid\n\nSociété Exemple au capital inventé\nRCS Exemple 000';
  const out = text((await buildFamilyPdf(d)).bytes);
  const legal = out.indexOf('Informations légales');
  assert.ok(legal > out.indexOf('Description Exemple'), 'après le corps de la fiche');
  assert.ok(out.indexOf('Société Exemple au capital inventé') > legal && out.indexOf('RCS Exemple 000') > legal);
  assert.ok(out.includes('Téléphone Exemple 00 00 · contact@exemple.invalid'), 'coordonnées en pied');
  assert.equal(out.split('Société Exemple au capital inventé').length, 2, 'le bloc légal n’est écrit qu’une fois');
});

test('Q18-014 : sans ligne vide rien ne change ; bloc « coordonnees » masqué : ni coordonnées ni bloc légal', async () => {
  const d = input();
  assert.doesNotMatch(text((await buildFamilyPdf(d)).bytes), /Informations légales/);
  d.layout.contact = 'Contact Exemple\n\nMention Exemple';
  d.layout.blocks = d.layout.blocks.filter((b) => b !== 'coordonnees');
  const out = text((await buildFamilyPdf(d)).bytes);
  assert.doesNotMatch(out, /Contact Exemple|Mention Exemple|Informations légales/);
});
