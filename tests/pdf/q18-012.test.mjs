// Q18-012, 013, 015 : qualification de la fiche PDF du site, de la famille publiée au fichier, sur cinq produits types.
// La chaîne réelle est jouée (`resolveFamilyPdf` puis `buildFamilyPdf`) ; seules les lectures (catalogue, contenus, réglages, octets des images, paliers) sont
// remplacées. Données inventées, aucune base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire, registerHooks } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { hooks, layout, png } from './helpers.mjs';
// Chargé avant les crochets de l’aide : ils réécriraient ses imports internes.
const sharp = createRequire(import.meta.url)('sharp');
hooks();

const world = { families: [], content: {}, shop: {}, media: new Map(), rows: new Map() };
globalThis.__q18012 = world;
const W = 'globalThis.__q18012';
const reads = {
  '@/lib/site-catalog/page': `export const catalogOrNull = async () => ({ families: ${W}.families, c0Generation: { snapshot: ${W}.snapshot } });`,
  '@/lib/site-content/v2-source': `export const getActiveContentV2 = async () => ${W}.content;`,
  '@/lib/site-shop/source': `export const getShopSettings = async () => ${W}.shop;`,
  '@/lib/site-catalog/source': `export const getCatalogSource = async () => ({ getMedia: async (sha) => ${W}.media.get(sha) ?? null });`,
  '@/lib/site-catalog/view': `export const priceRows = (_generation, item) => ${W}.rows.get(item.public_item_key) ?? [];`,
  '@/lib/site-catalog/clock': `export const serverNowUtc = () => '2027-01-03T10:00:00Z';`,
  '@/components/site/catalog-views': `export const categoryCrumbs = () => [{ label: 'Mobilier Exemple' }];`,
};
registerHooks({
  resolve(s, c, next) {
    return s in reads ? { url: `data:text/javascript,${encodeURIComponent(reads[s])}`, shortCircuit: true } : next(s, c);
  },
  // Le catalogue chargé par la chaîne contient du TypeScript que le simple retrait des types ne sait pas lire.
  load(url, c, next) {
    if (!url.startsWith('file:') || !url.endsWith('.ts') || url.includes('/node_modules/')) return next(url, c);
    return { format: 'module', source: ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText, shortCircuit: true };
  },
});
const { resolveFamilyPdf } = await import('../../lib/site-pdf/source.ts');
const { buildFamilyPdf } = await import('../../lib/site-pdf/render.ts');
const { makeKey } = await import('../../c0/ts/src/identity.ts');

const run = (cmd, args, bytes) => { const r = spawnSync(cmd, args, { input: bytes }); assert.equal(r.status, 0, r.stderr?.toString()); return r.stdout.toString(); };
const text = (bytes) => run('pdftotext', ['-layout', '-', '-'], bytes);
const flat = (s) => s.replace(/\s+/g, ' ');
const pages = (bytes) => Number(/Pages:\s+(\d+)/.exec(run('pdfinfo', ['-'], bytes))[1]);
// `pdfimages -list` : une ligne par image posée, après deux lignes d'en-tête. Les masques de transparence ne comptent pas.
const images = (bytes) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'q18-012-'));
  const file = path.join(dir, 'fiche.pdf');
  try {
    writeFileSync(file, bytes);
    return run('pdfimages', ['-list', file]).split('\n').slice(2).filter((l) => / image /.test(l)).map((l) => l.trim().split(/\s+/)).map((c) => ({ width: Number(c[3]), height: Number(c[4]) }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

const CONTACT = '04 00 00 00 00 · contact@exemple.invalid\nUn conseiller dédié à votre écoute, appel non surtaxé';
const LONG = Array.from({ length: 160 }, (_, i) => `Paragraphe Exemple numéro ${i + 1}, texte inventé assez long pour remplir une ligne entière de la page.`).join('\n');
const SIX = ['Matière', 'Longueur', 'Hauteur', 'Poids', 'Finition', 'Fixation'].map((label, i) => ({ label, value: `Valeur Exemple ${i + 1}` }));
const row = (amount) => ({ tier_quantity: 1, selected: true, error_codes: [], rate_id: 'r-1', unit_amount: amount, currency: 'EUR', tax_basis_or_status: 'HT', quantity_min: 1, quantity_max: null });
const item = (n, extra = {}) => ({ public_item_key: makeKey('item', 500 + n), public_family_key: 'PF-EXEMPLE', variant_axes: {}, public_media_refs: [], windows: [], ...extra });
const family = (extra = {}) => ({ public_family_key: 'PF-EXEMPLE', slug: 'banc-exemple', name: 'Banc Exemple', description_short: 'Résumé Exemple', description_long: 'Texte long Exemple', primary_category_key: 'C', secondary_category_keys: [], image_main_sha256: '', axes: [], items: [item(1)], characteristics: SIX, ...extra });

const SHA = 'a'.repeat(64);
/** Une image publiée comme la Factory la publie : une identité et sa vignette WebP. */
async function photo(width, height) {
  const bytes = await sharp(png(width, height)).webp().toBuffer();
  const derivative = { sha256: 'b'.repeat(64), width, height, mime: 'image/webp', size: bytes.length };
  world.snapshot = { contract_version: 'site_snapshot.v2', media_refs: [{ sha256: SHA, derivatives: [derivative] }] };
  world.media.set(derivative.sha256, { bytes, mime: 'image/webp' });
}
async function sheet({ fam = family(), rows = [row('123.45')], contact = CONTACT, legal = '' } = {}) {
  world.families = [fam];
  world.content = { pdf_layout: { ...layout, contact } };
  world.shop = { legalNotice: legal };
  world.rows = new Map(fam.items.map((i) => [i.public_item_key, rows]));
  const input = await resolveFamilyPdf('PF-EXEMPLE');
  return { input, ...(await buildFamilyPdf(input)) };
}

test('produit simple : vignette WebP publiée imprimée entière, textes, six caractéristiques, prix et contact', async () => {
  await photo(900, 600);
  const r = await sheet({ fam: family({ image_main_sha256: SHA }) });
  const out = flat(text(r.bytes));
  for (const s of ['Banc Exemple', 'Résumé Exemple', 'Texte long Exemple', '123,45 € HT', 'Référence PI-000501', ...SIX.map((c) => c.value)]) assert.ok(out.includes(s), s);
  assert.deepEqual(r.skipped, []);
  const placed = images(r.bytes);
  assert.ok(placed.some((i) => i.width === 900 && i.height === 600), `vignette aux dimensions publiées, sans rognage : ${JSON.stringify(placed)}`);
});

test('image portrait et image très large : entières, dimensions d’origine conservées', async () => {
  for (const [w, h] of [[400, 1200], [1600, 400]]) {
    await photo(w, h);
    const placed = images((await sheet({ fam: family({ image_main_sha256: SHA }) })).bytes);
    assert.ok(placed.some((i) => i.width === w && i.height === h), `${w}×${h} : ${JSON.stringify(placed)}`);
  }
});

const variants = () => family({ axes: [{ axis_key: 'longueur', label: 'Longueur' }], items: [
  item(1, { variant_axes: { longueur: '120 cm' }, characteristics: [{ label: 'Poids variante', value: 'Poids Exemple A' }] }),
  item(2, { variant_axes: { longueur: '180 cm' }, characteristics: [{ label: 'Poids variante', value: 'Poids Exemple B' }] }),
] });

test('variantes : références, axes et prix de chacune', async () => {
  const out = flat(text((await sheet({ fam: variants() })).bytes));
  for (const s of ['2 variantes', 'PI-000501', 'PI-000502', 'Longueur : 120 cm', 'Longueur : 180 cm', '123,45 € HT']) assert.ok(out.includes(s), s);
});

test('variantes : la caractéristique propre à chaque variante est imprimée sous elle, la commune une seule fois', async () => {
  const out = flat(text((await sheet({ fam: variants() })).bytes));
  const a = out.indexOf('Poids Exemple A'), b = out.indexOf('Poids Exemple B');
  assert.ok(a > 0 && b > a);
  assert.ok(out.lastIndexOf('PI-000501', a) > 0 && out.slice(a, b).includes('PI-000502 · Longueur : 180 cm'), 'chaque valeur sous sa variante');
});

test('variantes : une variante qui remplace une valeur de la famille ne laisse pas l’ancienne en commun ; bloc masqué, rien', async () => {
  const fam = variants();
  fam.items[1].characteristics = [{ label: 'Matière', value: 'Matière Exemple propre' }];
  const out = flat(text((await sheet({ fam })).bytes));
  assert.equal(out.split('Valeur Exemple 1').length - 1, 1, 'la valeur de la famille ne reste que sous la variante qui la porte');
  assert.ok(out.indexOf('Valeur Exemple 1') > out.indexOf('Caractéristiques techniques') && out.includes('Matière Exemple propre'));
  world.families = [fam];
  world.content = { pdf_layout: { ...layout, blocks: layout.blocks.filter((x) => x !== 'caracteristiques') } };
  const hidden = text((await buildFamilyPdf(await resolveFamilyPdf('PF-EXEMPLE'))).bytes);
  assert.doesNotMatch(hidden, /Poids Exemple|Matière Exemple|Valeur Exemple/);
});

test('prix sur demande : la mention, aucun montant, aucune date de prix', async () => {
  const out = flat(text((await sheet({ fam: family({ items: [item(1, { commercial_state: 'on_request' })] }), rows: [] })).bytes));
  assert.match(out, /Prix sur demande/);
  assert.doesNotMatch(out, /€|prix susceptible/);
});

test('sans image : seul le logo, aucun cadre ni message d’erreur', async () => {
  const r = await sheet();
  assert.deepEqual(r.photoShas, []);
  assert.deepEqual(r.skipped, []);
  assert.equal(images(r.bytes).length, 1);
  assert.doesNotMatch(text(r.bytes), /indisponible|manquant/i);
});

test('texte long : plusieurs pages, rien de tronqué, en-tête, pagination et contact sur chaque page, bloc légal à la fin', async () => {
  const r = await sheet({ fam: family({ description_long: LONG }), legal: 'Société Exemple au capital inventé\nRCS Exemple 000' });
  const n = pages(r.bytes);
  assert.ok(n >= 3, `pages : ${n}`);
  const out = text(r.bytes);
  for (const s of ['numéro 1,', 'numéro 80,', 'numéro 160,', 'RCS Exemple 000']) assert.ok(out.includes(s), s);
  for (let p = 1; p <= n; p++) {
    const page = run('pdftotext', ['-layout', '-f', String(p), '-l', String(p), '-', '-'], r.bytes);
    for (const s of ['FICHE PRODUIT', `Page ${p} / ${n}`, 'contact@exemple.invalid']) assert.ok(page.includes(s), `page ${p} : ${s}`);
  }
  assert.ok(out.indexOf('RCS Exemple 000') > out.indexOf('numéro 160,'));
});

test('Q18-013 : téléphone, courriel et phrase du conseiller viennent du réglage ; réglage vide, rien n’est fabriqué', async () => {
  const out = flat(text((await sheet()).bytes));
  assert.ok(out.includes('04 00 00 00 00 · contact@exemple.invalid') && out.includes('Un conseiller dédié à votre écoute, appel non surtaxé'));
  const none = text((await sheet({ contact: null })).bytes);
  assert.doesNotMatch(none, /conseiller|contact@|Coordonnées|04 00/);
});

test('Q18-013 : la phrase du conseiller sur sa propre ligne, sous le téléphone et le courriel', async () => {
  const lines = text((await sheet()).bytes).split('\n');
  const first = lines.findIndex((l) => l.includes('contact@exemple.invalid'));
  assert.ok(first >= 0 && !lines[first].includes('Un conseiller'));
  assert.ok(lines.slice(first + 1, first + 3).some((l) => l.includes('Un conseiller')));
});

test('Q18-013 : trois lignes saisies qui tiennent jointes restent dans le pied, jointes ; CR LF sans « ? »', async () => {
  const out = text((await sheet({ contact: 'Ligne Exemple A\r\nLigne Exemple B\r\nLigne Exemple C' })).bytes);
  assert.ok(out.includes('Ligne Exemple A · Ligne Exemple B · Ligne Exemple C'));
  assert.doesNotMatch(out, /Coordonnées|Exemple [ABC]\?/);
});

test('même donnée, même fiche : deux fabrications donnent le même texte', async () => {
  assert.equal(text((await sheet()).bytes), text((await sheet()).bytes));
});

const mixed = () => family({
  axes: [{ axis_key: 'type', label: 'Type' }, { axis_key: 'longueur', label: 'Longueur' }, { axis_key: 'accessoire', label: 'Accessoire' }],
  items: [
    item(1, { variant_axes: { type: 'Produit', longueur: '120 cm', accessoire: 'rv-none' } }),
    item(2, { variant_axes: { type: 'Produit', longueur: '180 cm', accessoire: 'rv-none' } }),
    item(3, { variant_axes: { type: 'Accessoire', longueur: 'rv-none', accessoire: 'Housse Exemple' }, characteristics: [{ label: 'Matière', value: 'Toile Exemple' }] }),
  ],
});

test('famille à accessoires : ils ne sont pas des variantes, leur section à part vient après le tableau, leurs caractéristiques ne dérangent pas celles du produit', async () => {
  const out = flat(text((await sheet({ fam: mixed() })).bytes));
  assert.match(out, /2 variantes/);
  const variantsAt = out.indexOf('Variantes et prix de vente'), accessoriesAt = out.indexOf('Accessoires compatibles');
  assert.ok(variantsAt > 0 && accessoriesAt > variantsAt);
  assert.ok(out.indexOf('PI-000503') > accessoriesAt && out.indexOf('Housse Exemple') > accessoriesAt, 'l’accessoire n’est que dans sa section');
  assert.doesNotMatch(out, /Type : |Toile Exemple/);
  assert.ok(out.indexOf('Valeur Exemple 1') < variantsAt && !out.slice(0, variantsAt).includes('PI-000501 · '), 'la caractéristique de la famille reste commune');
});

test('famille à accessoires, un seul article du produit : sa référence en tête ; bloc prix masqué, aucun accessoire', async () => {
  const fam = mixed();
  fam.items.splice(1, 1);
  assert.match(flat(text((await sheet({ fam })).bytes)), /Référence PI-000501/);
  world.content = { pdf_layout: { ...layout, blocks: layout.blocks.filter((x) => x !== 'prix') } };
  assert.doesNotMatch(text((await buildFamilyPdf(await resolveFamilyPdf('PF-EXEMPLE'))).bytes), /Accessoires|Housse/);
});

test('PDF : une offre dont le conditionnement dit déjà « 10 achetés + 1 offert » n’est pas redite sous « Offre : »', async () => {
  const fam = family({ axes: [{ axis_key: 'conditionnement', label: 'Conditionnement' }], items: [
    item(1, { variant_axes: { conditionnement: '10 achetés + 1 offert' }, pack: { paid_units: 10, free_units: 1 } }),
    item(2, { variant_axes: { conditionnement: 'Lot inventé' }, pack: { paid_units: 3, free_units: 1 } }),
  ] });
  const out = flat(text((await sheet({ fam })).bytes));
  assert.equal(out.includes('Offre : 10 achetés + 1 offert'), false, 'redite');
  assert.ok(out.includes('10 achetés + 1 offert'));
  assert.ok(out.includes('Offre : 3 achetés + 1 offert'), 'gardée quand le conditionnement ne le dit pas');
});
