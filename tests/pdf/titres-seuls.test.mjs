// Un titre de section (ou le nom d'une variante, ou l'en-tête d'un tableau) ne reste jamais seul en bas de page : fiche publique et aperçu. La longueur de la
// description est balayée pour amener chaque titre au bord. Valeurs inventées, aucune base.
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
const { buildFamilyPdf } = await import('../../lib/site-pdf/render.ts');

const row = { quantity: '1 unité et plus', amount: '12,34 € HT', reference: '15,00 €', status: null };
const chars = [{ label: 'Matière inventée', value: 'Acier inventé' }, { label: 'Hauteur', value: '74 cm' }];
const variant = (n) => ({ reference: `PI-00000${n}`, label: `Taille : T${n}`, pack: false, offer: null, rows: [row], characteristics: [{ label: 'Longueur', value: `${n} m` }] });
const input = (lines, extra = {}) => ({
  familyKey: 'PF-EXEMPLE', name: 'Banc Exemple', description: Array.from({ length: lines }, (_, i) => `Ligne inventée ${i + 1}.`).join('\n'),
  characteristics: chars, price: null, unpriced: null, priceDay: '2027-01-03', layout: { ...layout, contact: null }, photos: [],
  variants: [variant(1), variant(2)], accessories: [{ ...variant(3), label: 'Housse inventée', characteristics: undefined }], delivery: 'Délai inventé', legal: 'Mention inventée', ...extra,
});
const TITLES = /^(Description|Caractéristiques techniques|Variantes( et prix de vente)?|Accessoires compatibles|Conditions commerciales|Informations légales|Référence\b.*|(PI-\d+ · )?Taille : T\d)$/;
// Un interligne de description vaut environ 18 points, un de résumé 13 : les croiser amène chaque titre à quelques points près du bord.
async function orphans(lines, extra, intro = 0) {
  const r = spawnSync('pdftotext', ['-layout', '-', '-'], { input: (await buildFamilyPdf(input(lines, { summary: Array.from({ length: intro }, (_, i) => `Résumé inventé ${i + 1}.`).join('\n'), ...extra }))).bytes });
  assert.equal(r.status, 0, r.stderr?.toString());
  return r.stdout.toString().split('\f').slice(0, -1).flatMap((page, n) => {
    const last = page.split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).filter((l) => l && !/^Page \d+ \/ \d+$/.test(l)).at(-1) ?? '';
    return TITLES.test(last) ? [`${lines} + ${intro} lignes, page ${n + 1} : « ${last} »`] : [];
  });
}

for (const [name, extra] of [['fiche publique', {}], ['aperçu d’un produit non créé', { preview: true }]]) {
  test(`${name} : aucun titre seul en bas de page, quelle que soit la longueur de la description`, async () => {
    const found = [];
    for (let lines = 1; lines <= 90; lines++) for (let intro = 0; intro < 5; intro++) found.push(...await orphans(lines, extra, intro));
    assert.deepEqual(found, []);
  });
}
