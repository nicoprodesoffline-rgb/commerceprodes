// Le complément de données de recette : le jeu complété est accepté par le contrat, le vrai catalogue du site le lit, et chaque PDF ajouté sort en 200.
// Seules les lectures en base sont remplacées. Valeurs inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { hooks, png } from './helpers.mjs';
import { createHash } from 'node:crypto';
import { addedMedia, completeCatalogue, completeContent } from '../../scripts/recette/completer-fiche.mjs';
hooks();

const world = {};
globalThis.__recette = world;
const reads = {
  '@/lib/site-catalog/source': `export const getCatalogSource = async () => ({ kind: 'db', getGeneration: async () => ({ status: 'ACTIVE', snapshot: globalThis.__recette.snapshot, catalogue_sequence: globalThis.__recette.snapshot.catalogue_sequence }), getMedia: async (sha) => globalThis.__recette.media.get(sha) ?? null }); export class CatalogUnavailable extends Error {}`,
  '@/lib/site-content/v2-source': `export const getActiveContentV2 = async () => globalThis.__recette.content;`,
  '@/lib/site-shop/source': `export const getShopSettings = async () => ({ legalNotice: globalThis.__recette.content.shop.legal_notice });`,
  '@/lib/site-catalog/clock': `export const serverNowUtc = () => '2026-12-11T10:00:00Z';`,
};
// Le catalogue réel importe sa source et l'horloge par chemin relatif, et la génération (base PostgreSQL) : mêmes doublures.
reads['./source'] = reads['@/lib/site-catalog/source'];
reads['./clock'] = reads['@/lib/site-catalog/clock'] + ' export class ConfigInvalid extends Error {}';
reads['@/lib/site-db/generation'] = `export const deepFreeze = (value) => value;`;
registerHooks({
  resolve(s, c, next) {
    return s in reads ? { url: `data:text/javascript,${encodeURIComponent(reads[s])}`, shortCircuit: true } : next(s, c);
  },
  load(url, c, next) {
    if (!url.startsWith('file:') || !url.endsWith('.ts') || url.includes('/node_modules/')) return next(url, c);
    return { format: 'module', source: ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText, shortCircuit: true };
  },
});
const { makeKey } = await import('../../c0/ts/src/identity.ts');
const jsonc = await import('../../c0/ts/src/jsonc.ts');
const snapshotContract = await import('../../c0v2/ts/src/snapshot.ts');
const contentContract = await import('../../c0v2/ts/src/content.ts');
const { resolveFamilyPdf } = await import('../../lib/site-pdf/source.ts');
const { buildFamilyPdf } = await import('../../lib/site-pdf/render.ts');
const { createPdfHandler } = await import('../../lib/site-pdf/http.ts');

const fixture = (file) => JSON.parse(readFileSync(new URL(`../../c0v2/fixtures/documents/${file}`, import.meta.url), 'utf8'));
const parsed = (doc) => jsonc.parseBytes(jsonc.canonicalBytes(doc), 1 << 26);
world.snapshot = parsed(completeCatalogue(fixture('V2_CATALOGUE/snapshot_v2_ready.json'), { makeKey, payloadSha256: snapshotContract.payloadSha256 }));
world.content = parsed(completeContent(fixture('V2_CONTENT/content_ready.json'), { payloadSha256: contentContract.payloadSha256 }));
// Comme en production : le catalogue servi est gelé puis inscrit comme vérifié ; c'est ce qui fait lire une génération v2 par la vue des prix.
const freeze = (value) => { if (value !== null && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const { markVerified } = await import('../../lib/site-db/verified.ts');
markVerified(freeze(world.snapshot));

test('jeu complété : accepté par le contrat (forme, sens, empreintes), catalogue et contenus', () => {
  assert.equal(snapshotContract.shapeProblem(world.snapshot), null);
  assert.deepEqual(snapshotContract.semanticFindings(world.snapshot)[0], []);
  assert.deepEqual(snapshotContract.integrityCodes(world.snapshot), []);
  assert.equal(contentContract.shapeProblem(world.content), null);
  assert.equal(world.content.payload_sha256, contentContract.payloadSha256(world.content));
});

// `pdfimages -list` veut un fichier : le nombre d'images posées se lit dans le PDF lui-même.
const imageCount = (bytes) => (bytes.toString('latin1').match(/\/Subtype \/Image/g) ?? []).length;
world.media = new Map(addedMedia().files.map((bytes) => [createHash('sha256').update(bytes).digest('hex'), { bytes, mime: 'image/png' }]));
const flat = (bytes) => { const r = spawnSync('pdftotext', ['-layout', '-', '-'], { input: bytes }); assert.equal(r.status, 0, r.stderr?.toString()); return r.stdout.toString().replace(/\s+/g, ' '); };
const get = createPdfHandler({ resolve: resolveFamilyPdf, document: async (input) => (await buildFamilyPdf(input)).bytes });
async function sheet(slug) {
  const family = world.snapshot.families.find((f) => f.slug === slug);
  const answer = await get(new Request('http://site.invalid/pdf'), family.public_family_key);
  assert.equal(answer.status, 200, slug);
  assert.equal(answer.headers.get('content-type'), 'application/pdf');
  const bytes = Buffer.from(await answer.arrayBuffer());
  assert.ok(imageCount(bytes) >= 1, `${slug} : la photo est posée`);
  return flat(bytes);
}

test('PDF du mange-debout : 200, offre dite une fois, prix barré, contact et bloc légal', async () => {
  const out = await sheet('mange-debout-recette');
  for (const shown of ['Mange-debout Recette', '10 achetés + 1 offert', '39,00', 'au lieu de', '390,00', 'contact@exemple.invalid', 'Société Recette (inventée)']) assert.ok(out.includes(shown), shown);
  assert.equal(out.includes('Offre : 10 achetés'), false, 'redite');
  assert.equal(out.includes('PRIX PUBLIC Sur'), false, 'le prix d’appel existe');
});

test('PDF de la table 183 × 76 : 200, dimensions, accessoire dans sa section, hors des variantes', async () => {
  const out = await sheet('table-183x76-recette');
  for (const shown of ['Table pliante Recette 183 × 76 cm', '183 × 76 cm', 'Accessoires compatibles', 'Housse de transport (inventée)', '14,90', '54,00']) assert.ok(out.includes(shown), shown);
  assert.equal(out.includes('2 variantes'), false);
});
