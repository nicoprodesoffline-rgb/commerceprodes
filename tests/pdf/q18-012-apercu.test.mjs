// Q18-012 (parité, un seul moteur) : le PDF d'un produit non créé, rendu par le moteur de la fiche publique à partir du document d'aperçu de famille
// (§4.6) et de `pdf_layout`. Ni prix, ni référence, ni identifiant. Données inventées, aucune base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { hooks, layout } from './helpers.mjs';
hooks();
registerHooks({
  load(url, c, next) {
    if (!url.startsWith('file:') || !url.endsWith('.ts') || url.includes('/node_modules/')) return next(url, c);
    return { format: 'module', source: ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText, shortCircuit: true };
  },
});

const article = (type, accessoire, taille, extra = {}) => ({ variant_axes: { type, accessoire, taille }, media_refs: [], characteristics: [], ...extra });
const NOW = '2027-01-03T10:00:00Z';
const win = (quantity_min, quantity_max, unit_amount, valid_from_utc = '2026-01-01T00:00:00Z', valid_until_utc = null) => ({ quantity_min, quantity_max, unit_amount, valid_from_utc, valid_until_utc });
const CONTACT = '04 00 00 00 00 · contact@exemple.invalid';
const doc = {
  family: {
    name: 'Banc Inventé', description_short: 'Résumé inventé', description_long: 'Texte long inventé', image_main_sha256: null,
    axes: [{ axis_key: 'type', label: 'Type' }, { axis_key: 'accessoire', label: 'Accessoire' }, { axis_key: 'taille', label: 'Taille' }],
    category_path: ['Rubrique inventée'], characteristics: [{ label: 'Matière', value: 'Acier inventé' }], delivery_delay: '3 semaines', documents: [],
    items: [
      article('Produit', 'rv-none', 'Petit'),
      article('Produit', 'rv-none', 'Grand', { characteristics: [{ label: 'Longueur', value: 'Deux mètres' }] }),
      article('Produit', 'rv-none', 'Moyen', { commercial_state: 'unavailable' }),
      article('Accessoire', 'Housse inventée', 'rv-none'),
    ],
  },
  media: [],
  pdf_layout: { ...layout, contact: CONTACT },
};

const text = (bytes) => { const r = spawnSync('pdftotext', ['-layout', '-', '-'], { input: bytes }); assert.equal(r.status, 0, r.stderr?.toString()); return r.stdout.toString().replace(/\s+/g, ' '); };

async function sheet(override = {}) {
  const { familyPreviewPdfInput } = await import('../../lib/site-preview/family-pdf.ts');
  const { buildFamilyPdf } = await import('../../lib/site-pdf/render.ts');
  const input = familyPreviewPdfInput({ ...doc, ...override }, { legal: 'Mention légale inventée', site: 'exemple.invalid', readMedia: async () => null, nowUtc: NOW });
  return text((await buildFamilyPdf(input)).bytes);
}

test('Q18-012 : le PDF d\'un produit non créé porte le contenu saisi, avec la mise en page de la fiche, et se dit non publié', async () => {
  const out = await sheet();
  for (const shown of ['Aperçu : produit non publié', 'Banc Inventé', 'Résumé inventé', 'Texte long inventé', 'Rubrique inventée', 'Petit', 'Grand', 'Acier inventé', 'Deux mètres',
    'Accessoires compatibles', 'Housse inventée', 'Temporairement indisponible', '3 semaines', CONTACT, 'Mention légale inventée']) assert.ok(out.includes(shown), shown);
});

test('Q18-012 : ni prix, ni référence, ni identifiant dans le PDF d\'un produit non créé', async () => {
  const out = await sheet();
  for (const hidden of ['€', 'PRIX PUBLIC', 'Prix sur demande', 'Référence', 'références', 'apercu', 'Prix publics au']) assert.equal(out.includes(hidden), false, hidden);
});

test('Q18-012 : les blocs masqués par la mise en page en cours ne sortent pas', async () => {
  const out = await sheet({ pdf_layout: { ...layout, blocks: ['description'], contact: CONTACT } });
  assert.ok(out.includes('Texte long inventé'));
  for (const hidden of ['Accessoires compatibles', 'Acier inventé', CONTACT]) assert.equal(out.includes(hidden), false, hidden);
});

test('Q18-012 : seules les fenêtres valables à l\'instant du dessin sortent, dans l\'ordre reçu, hors taxes ; ni « À partir de » ni référence', async () => {
  const [first, ...rest] = doc.family.items;
  const price_windows = [win(1, 9, '12.34'), win(10, null, '11.11'), win(1, null, '99.99', '2028-01-01T00:00:00Z'), win(1, null, '88.88', '2026-01-01T00:00:00Z', NOW)];
  const out = await sheet({ family: { ...doc.family, items: [{ ...first, price_windows }, ...rest] } });
  for (const shown of ['12,34', '11,11', 'HT', 'Quantité', 'Prix de vente', 'Prix publics au 3 janvier 2027']) assert.ok(out.includes(shown), shown);
  assert.ok(out.indexOf('12,34') < out.indexOf('11,11'));
  for (const hidden of ['99,99', '88,88', 'À partir de', 'PRIX PUBLIC ', 'Référence', 'apercu']) assert.equal(out.includes(hidden), false, hidden);
});

test('Q18-012 (relecture QA) : sans aucun prix ni état, ni colonne « Quantité » ni « Prix de vente » vides', async () => {
  const items = doc.family.items.filter((i) => !i.commercial_state);
  const out = await sheet({ family: { ...doc.family, items } });
  assert.ok(out.includes('Petit') && out.includes('Grand') && out.includes('Variantes'));
  for (const hidden of ['Quantité', 'Prix de vente', 'Variantes et prix']) assert.equal(out.includes(hidden), false, hidden);
});

test('Q18-012 : un état commercial sans aucun palier garde sa place, sans colonne « Quantité » vide', async () => {
  const items = doc.family.items.filter((i) => i.variant_axes.type === 'Produit');
  const out = await sheet({ family: { ...doc.family, items } });
  assert.ok(out.includes('Temporairement indisponible') && out.includes('Prix de vente'));
  assert.equal(out.includes('Quantité'), false);
});

test('Q18-012 : chaque document accepté des jeux communs se dessine (forme du contrat = forme lue par le moteur)', async () => {
  const { familyPreviewPdfInput } = await import('../../lib/site-preview/family-pdf.ts');
  const { buildFamilyPdf } = await import('../../lib/site-pdf/render.ts');
  const { parseBytes } = await import('../../c0/ts/src/jsonc.ts');
  const root = new URL('../../c0v2/fixtures/', import.meta.url);
  const { cases } = JSON.parse(readFileSync(new URL('VERDICTS.json', root), 'utf8'));
  const accepted = Object.entries(cases).filter(([name, c]) => name.startsWith('V2_FAMILY_PDF.') && c.accepted).map(([name]) => name.split('.')[1]);
  assert.ok(accepted.length >= 3, `${accepted.length} documents`);
  for (const name of accepted) {
    const { input } = JSON.parse(readFileSync(new URL(`cases/V2_FAMILY_PDF/${name}.json`, root), 'utf8'));
    const document = parseBytes(new Uint8Array(readFileSync(new URL(input.preview.$bytes, root))), 1 << 20);
    const sheetInput = familyPreviewPdfInput(document, { legal: null, site: null, readMedia: async () => null, nowUtc: input.now_utc });
    const out = text((await buildFamilyPdf(sheetInput)).bytes);
    assert.ok(out.includes('Aperçu : produit non publié'), name);
    assert.equal(/apercu-\d|Référence/.test(out), false, name);
  }
});
