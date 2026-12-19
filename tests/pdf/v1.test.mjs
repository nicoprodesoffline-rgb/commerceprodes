// Fiche produit PDF publique V1 (maquette 09) : mise en page, gardes de prix publiés, visibilité des blocs, multipage. Données inventées, aucune base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { hooks, input, png } from './helpers.mjs';
hooks();
const { buildFamilyPdf } = await import('../../lib/site-pdf/render.ts');
const { pdfVariant } = await import('../../lib/site-pdf/model.ts');
const { price } = await import('../../components/site/format.ts');
const { makeKey } = await import('../../c0/ts/src/identity.ts');

const run = (cmd, args, bytes) => { const r = spawnSync(cmd, args, { input: bytes }); assert.equal(r.status, 0, r.stderr?.toString()); return r.stdout.toString(); };
const text = bytes => run('pdftotext', ['-layout', '-', '-'], bytes);
const pageText = (bytes, n) => run('pdftotext', ['-layout', '-f', String(n), '-l', String(n), '-', '-'], bytes);
const info = bytes => run('pdfinfo', ['-'], bytes);
const pages = bytes => Number(/Pages:\s+(\d+)/.exec(info(bytes))[1]);
const flat = s => s.replace(/\s+/g, ' ');
// Ligne de palier telle que `priceRows` la rend (forme `PriceGridRow`), inventée.
const row = (min, max, amount, extra = {}) => ({ tier_quantity: min, selected: true, error_codes: [], rate_id: `r-${min}`, unit_amount: amount, currency: 'EUR', tax_basis_or_status: 'HT', quantity_min: min, quantity_max: max, ...extra });
const quote = min => ({ tier_quantity: min, selected: false, error_codes: ['QUOTE_ONLY'], rate_id: null, unit_amount: null, currency: null, tax_basis_or_status: null, quantity_min: min, quantity_max: null });
const view = (n, rows, axes = [{ label: 'Coloris', value: `Teinte Exemple ${n}` }]) => ({ public_item_key: makeKey('item', 400 + n), axes, rows });

const v1 = () => ({ ...input(), summary: 'Résumé Exemple', crumbs: ['Mobilier Exemple', 'Bancs Exemple'], site: 'exemple.invalid',
  variants: [pdfVariant(view(1, [row(1, 9, '111.10'), row(10, null, '99.90')]), null)], unpriced: null, delivery: 'Délai de livraison : 3 semaines Exemple' });

test('maquette 09 : A4 portrait, en-tête PRODES / FICHE PRODUIT / site, fil d’Ariane, référence courte, pied paginé', async () => {
  const d = v1();
  const { bytes } = await buildFamilyPdf(d);
  assert.match(info(bytes), /Page size:\s+595\.28 x 841\.89 pts \(A4\)/);
  const out = text(bytes);
  for (const s of ['PRODES', 'FICHE PRODUIT', 'exemple.invalid', 'Mobilier Exemple › Bancs Exemple', 'Référence PI-000401', 'PRIX PUBLIC', 'Page 1 / 1', 'Contact Exemple']) assert.ok(out.includes(s), s);
  for (const s of ['Caractéristiques techniques', 'Variantes et prix de vente', 'Conditions commerciales', 'Description']) assert.ok(out.includes(s), s);
  assert.ok(out.includes('3 semaines Exemple'));
});

test('ordre du corps = pdf_layout.blocks ; contact dans le pied', async () => {
  const d = v1(); d.layout.blocks = ['coordonnees', 'prix', 'caracteristiques', 'description'];
  const out = text((await buildFamilyPdf(d)).bytes);
  let previous = -1;
  for (const s of ['Variantes et prix de vente', 'Conditions commerciales', 'Caractéristiques techniques', 'Description Exemple']) { const i = out.indexOf(s); assert.ok(i > previous, s); previous = i; }
  assert.ok(out.lastIndexOf('Contact Exemple') > out.indexOf('Description Exemple'), 'le contact est dans le pied, sous le corps');
  assert.match(out, /au 3 janvier 2027/); assert.match(out, /prix susceptible d'évoluer/);
});

test('un bloc masqué n’apparaît nulle part (résumé, prix, variantes, caractéristiques, contact, photos)', async () => {
  const hidden = {
    description: ['Résumé Exemple', 'Description Exemple'],
    prix: ['123,45', '111,10', '99,90', 'PRIX PUBLIC', 'Variantes et prix', 'janvier', '3 semaines Exemple'],
    caracteristiques: ['Bois Exemple', 'Matière'],
    coordonnees: ['Contact Exemple'],
  };
  for (const [block, absent] of Object.entries(hidden)) {
    const d = v1(); d.layout.blocks = d.layout.blocks.filter(b => b !== block);
    const out = text((await buildFamilyPdf(d)).bytes);
    for (const s of absent) assert.ok(!out.includes(s), `${block} masqué : « ${s} » imprimé`);
    assert.match(out, /Banc Exemple/);
  }
  const d = v1(); d.layout.blocks = d.layout.blocks.filter(b => b !== 'images');
  let loads = 0; d.photos = [{ sha256: 'p', mime: 'image/png', size: 1, load: async () => { loads++; return png(40, 30); } }];
  const r = await buildFamilyPdf(d); assert.equal(loads, 0); assert.deepEqual(r.photoShas, []);
});

test('prix publiés seulement : chaque montant imprimé vient de priceRows (tarif, prix barré) ou de familyPrice ; jamais l’économie calculée', async () => {
  const rows = [row(1, 4, '1234.56', { reference_amount: '1500.00', economy: '265.44', promo: true }), row(5, null, '1100.00')];
  const d = v1();
  d.variants = [pdfVariant(view(1, rows), null), pdfVariant(view(2, [row(1, null, '77.70'), quote(50)]), 'Lot de 10')];
  d.price = `À partir de ${price('77.70', 'HT')}`;
  const allowed = new Set(['1 234,56 €', '1 500,00 €', '1 100,00 €', '77,70 €']);
  const out = flat(text((await buildFamilyPdf(d)).bytes));
  const printed = [...out.matchAll(/\d{1,3}(?: \d{3})*,\d{2} €/g)].map(m => m[0]);
  assert.ok(printed.length >= 5, printed.join(' | '));
  for (const amount of printed) assert.ok(allowed.has(amount), `montant hors données publiées : ${amount}`);
  assert.ok(!out.includes('265,44'), 'économie jamais imprimée');
  assert.ok(out.includes('au lieu de 1 500,00 €'), 'prix barré publié dit comme tel');
  assert.ok(out.includes('1 234,56 € HT / unité'), 'base et unité de la grille web');
  assert.ok(out.includes('77,70 € HT') && !out.includes('77,70 € HT / unité'), 'conditionnement : prix du lot, jamais « / unité »');
  assert.ok(out.includes('Prix sur devis'));
});

test('pdfVariant : référence courte, axes publiés, lot X+Y tel que publié, palier non chiffré', () => {
  const v = pdfVariant(view(7, [quote(1), { ...quote(5), error_codes: ['PRICE_WINDOW_UNAVAILABLE'] }], [{ label: 'Coloris', value: 'Rouge' }, { label: 'Conditionnement', value: 'Lot de 10' }]), 'Lot de 10', { paid_units: 10, free_units: 2 });
  assert.deepEqual(v, { reference: 'PI-000407', label: 'Coloris : Rouge · Conditionnement : Lot de 10', pack: true, offer: '10 achetés + 2 offerts',
    rows: [{ quantity: '1 × Lot de 10 et plus', amount: null, reference: null, status: 'Prix sur devis' }, { quantity: '5 × Lot de 10 et plus', amount: null, reference: null, status: 'Prix sur demande' }] });
  assert.equal(pdfVariant(view(1, []), null, { paid_units: 1, free_units: 1 }).offer, '1 acheté + 1 offert');
});

test('famille sans prix ou sur devis : « Sur devis », aucun montant, aucune date de prix', async () => {
  const d = v1(); d.price = null; d.unpriced = 'QUOTE_ONLY'; d.variants = [pdfVariant(view(1, [quote(1)]), null)];
  const out = text((await buildFamilyPdf(d)).bytes);
  assert.match(out, /Sur devis/); assert.match(out, /Prix sur devis/);
  assert.doesNotMatch(out, /€|janvier|à partir de|À partir de/);
  d.unpriced = 'UNAVAILABLE'; d.variants = [];
  const other = text((await buildFamilyPdf(d)).bytes);
  assert.match(other, /Sur demande/); assert.doesNotMatch(other, /€|janvier|Sur devis/);
});

test('beaucoup de variantes et de paliers : plusieurs pages, en-tête de table et pied répétés, aucune ligne coupée ni perdue', async () => {
  const d = v1();
  const expected = [];
  d.variants = Array.from({ length: 40 }, (_, n) => {
    const rows = [1, 10, 50, 100, 250].map((min, k, all) => {
      const amount = `${(900 - n * 10 - k).toFixed(0)}.${String(n % 100).padStart(2, '0')}`;
      expected.push(flat(price(amount, 'HT')));
      return row(min, k + 1 < all.length ? all[k + 1] - 1 : null, amount);
    });
    return pdfVariant(view(n + 1, rows), null);
  });
  const { bytes } = await buildFamilyPdf(d);
  const count = pages(bytes); assert.ok(count >= 3, `pages : ${count}`);
  let seen = [];
  let tablePages = 0;
  for (let p = 1; p <= count; p++) {
    const t = pageText(bytes, p);
    assert.ok(t.includes(`Page ${p} / ${count}`), `pied page ${p}`);
    assert.ok(t.includes('FICHE PRODUIT'), `en-tête page ${p}`);
    const amounts = [...flat(t).matchAll(/(\d{3},\d{2} € HT) \/ unité/g)].map(m => m[1]);
    if (amounts.length > 0) { tablePages++; assert.ok(t.includes('Référence') && t.includes('Prix de vente'), `en-tête de table page ${p}`); }
    seen = seen.concat(amounts);
  }
  assert.ok(tablePages >= 2);
  assert.deepEqual(seen, expected, 'chaque palier une fois, dans l’ordre, sur une seule page');
  assert.ok(text(bytes).includes('PI-000440'));
});

test('long texte : paginé sans troncature, chaque page garde en-tête et pied', async () => {
  const d = v1();
  d.description = Array.from({ length: 60 }, (_, i) => `Paragraphe Exemple ${i + 1}. ` + 'Texte rédactionnel inventé pour la recette, assez long pour remplir les pages. '.repeat(6)).join('\n\n') + '\n\nFIN-DU-TEXTE-EXEMPLE';
  const { bytes } = await buildFamilyPdf(d);
  const count = pages(bytes); assert.ok(count >= 3);
  const all = text(bytes);
  assert.ok(all.includes('Paragraphe Exemple 60.') && all.includes('FIN-DU-TEXTE-EXEMPLE'));
  for (let p = 1; p <= count; p++) { const t = pageText(bytes, p); assert.ok(t.includes('FICHE PRODUIT') && t.includes(`Page ${p} / ${count}`), `page ${p}`); }
});

test('sans visuel : photo absente consignée, essentiel en pleine largeur ; coordonnées longues imprimées en section, jamais tronquées', async () => {
  const d = v1(); d.photos = [{ sha256: 'absente', mime: 'image/jpeg', size: 1, load: async () => null }];
  const r = await buildFamilyPdf(d);
  assert.deepEqual(r.photoShas, []); assert.ok(r.skipped.some(s => s.code === 'MEDIA_MISSING'));
  assert.match(text(r.bytes), /PRIX PUBLIC/);
  const long = v1(); long.layout.contact = Array.from({ length: 12 }, (_, i) => `Ligne de contact Exemple ${i + 1}`).join('\n');
  const out = text((await buildFamilyPdf(long)).bytes);
  assert.match(out, /Coordonnées/); assert.match(out, /Ligne de contact Exemple 12/);
});

test('visuel : principale puis deux complémentaires, autres vues ensuite, ordre des photos retenues', async () => {
  const d = v1(); d.photos = Array.from({ length: 5 }, (_, i) => ({ sha256: `s${i}`, mime: 'image/png', size: 1, load: async () => png(60, 40, i + 1) }));
  const r = await buildFamilyPdf(d);
  assert.deepEqual(r.photoShas, ['s0', 's1', 's2', 's3', 's4']);
  assert.match(text(r.bytes), /Autres vues/);
  d.photos = d.photos.slice(0, 3); assert.doesNotMatch(text((await buildFamilyPdf(d)).bytes), /Autres vues/);
});

test('variante coupée par un saut de page : libellé redit en entier en haut de page, jamais recouvert par le palier suivant', async () => {
  const d = v1(); d.description = '';
  const label = [{ label: 'Variante', value: 'Libellé Exemple long sur plusieurs lignes pour la recette, avec beaucoup de mots inventés, jusqu’au mot FINLIBELLE' }];
  d.variants = [pdfVariant(view(1, Array.from({ length: 70 }, (_, k) => row(k * 10 + 1, k * 10 + 10, `${500 - k}.00`)), label), null)];
  const { bytes } = await buildFamilyPdf(d);
  const r = spawnSync('pdftotext', ['-bbox', '-f', '2', '-l', '2', '-', '-'], { input: bytes }); assert.equal(r.status, 0);
  const words = [...r.stdout.toString().matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(m => ({ x: +m[1], top: +m[2], bottom: +m[3], w: m[4] }));
  const end = words.find(w => w.w === 'FINLIBELLE'); assert.ok(end, 'libellé redit en haut de la page 2');
  const quantities = words.filter(w => w.x > 326 && w.x < 340 && /^\d+$/.test(w.w)).sort((a, b) => a.top - b.top);
  assert.ok(quantities.length >= 2);
  assert.ok(quantities[1].top > end.bottom, `palier suivant à ${quantities[1].top}, libellé jusqu’à ${end.bottom}`);
});

// Relecture PARCOURS de 2eb848f0 (P2-1 à P2-3).
test('P2-1 : un lot X+Y sans axe de conditionnement n’est jamais « / unité »', async () => {
  const d = v1(); d.variants = [pdfVariant(view(8, [row(1, null, '321.00')]), null, { paid_units: 3, free_units: 1 })];
  const out = flat(text((await buildFamilyPdf(d)).bytes));
  assert.ok(out.includes('321,00 € HT'), out); assert.ok(!out.includes('321,00 € HT / unité'));
  assert.ok(out.includes('Offre : 3 achetés + 1 offert'));
});

test('P2-2 : prix masqué, « N variantes » sans renvoi au tableau ; l’empreinte suit les variantes quel que soit le masquage', async () => {
  const { fingerprint } = await import('../../lib/site-pdf/model.ts');
  const d = v1(); d.layout.blocks = d.layout.blocks.filter(b => b !== 'prix');
  d.variants = [1, 2, 3].map(n => pdfVariant(view(n, [row(1, null, '10.00')]), null));
  const out = text((await buildFamilyPdf(d)).bytes);
  assert.match(out, /3 variantes/); assert.doesNotMatch(out, /tableau des prix/);
  const fewer = structuredClone({ ...d, photos: [] }); fewer.variants = fewer.variants.slice(0, 2);
  assert.notEqual(fingerprint(fewer, []), fingerprint({ ...d, photos: [] }, []));
});

test('P2-3 : résumé long (45 lignes, 935 caractères) en section paginée ; libellé et montant du prix toujours ensemble', async () => {
  const d = v1(); d.photos = [{ sha256: 'v', mime: 'image/png', size: 1, load: async () => png(60, 40) }];
  d.summary = Array.from({ length: 45 }, (_, i) => `Ligne ${String(i + 1).padStart(2, '0')} Exemple`).join('\n').padEnd(934, '.') + 'Z';
  assert.equal(d.summary.length, 935);
  const { bytes } = await buildFamilyPdf(d);
  const count = pages(bytes);
  let pricePage = 0;
  for (let p = 1; p <= count; p++) {
    const t = flat(pageText(bytes, p));
    if (t.includes('PRIX PUBLIC')) { pricePage = p; assert.ok(t.includes('À partir de 123,45'), `montant séparé du libellé, page ${p}`); }
  }
  assert.equal(pricePage, 1);
  const all = text(bytes);
  assert.match(all, /Présentation/); assert.match(all, /Ligne 45 Exemple/);
  for (let p = 1; p < count; p++) assert.ok(pageText(bytes, p).split('\n').filter(l => l.trim()).length > 12, `page ${p} presque vide`);
});
