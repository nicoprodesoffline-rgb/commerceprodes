// Complément de données de recette « fiche et PDF » — valeurs INVENTÉES. Ajoute à un jeu v2 (snapshot_v5.json, contenu_v5.json) deux familles : un
// mange-debout avec une offre « achetés + offerts » et une table pliante 183 × 76 dimensionnée avec un accessoire ; aux contenus : `pdf_layout` et un bloc légal.
// L'original n'est jamais modifié : une copie complète est écrite dans le dossier de sortie (octets canoniques C0, empreintes recalculées).
//   npm run c0:build && npm run c0v2:build && node scripts/recette/completer-fiche.mjs <dossier du jeu> <dossier de sortie neuf>
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const price = (rate_id, quantity_min, quantity_max, unit_amount, reference_unit_amount = null) => ({
  currency: "EUR", offer_price_version_public: "OPV-RECETTE", price_nature: "BASE", quantity_max, quantity_min, rate_id, reference_unit_amount,
  tax_basis_or_status: "HT", unit_amount, valid_from_utc: "2026-01-01T00:00:00Z", valid_until_utc: null,
});
/** Une image PNG unie avec un « plateau » et deux « pieds » : assez pour voir qu'une photo est bien posée. */
function drawing(width, height) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body) >>> 0, out.length - 4); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height, 0xee);
  for (let y = 0; y < height; y++) {
    rows[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const top = y > height * 0.35 && y < height * 0.43 && x > width * 0.15 && x < width * 0.85;
      const leg = y >= height * 0.43 && y < height * 0.75 && ((x > width * 0.2 && x < width * 0.23) || (x > width * 0.77 && x < width * 0.8));
      if (top || leg) rows.fill(0x55, y * (width * 3 + 1) + 1 + x * 3, y * (width * 3 + 1) + 4 + x * 3);
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** L'image des familles ajoutées et sa version réduite (le PDF n'imprime que des versions réduites) : la fiche média et les deux fichiers. */
export function addedMedia() {
  const describe = (bytes) => ({ sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length, mime: "image/png" });
  const original = drawing(1600, 1200), reduced = drawing(1200, 900);
  return { ref: { ...describe(original), alt: "Dessin de recette", public_name: null, derivatives: [{ ...describe(reduced), width: 1200, height: 900 }] }, files: [original, reduced] };
}

const marks = (values) => Object.entries(values).map(([label, value]) => ({ label, value }));

/** `makeKey` : celui du contrat (c0/ts/src/identity). Rend les familles ajoutées, rattachées à la rubrique de la première famille du jeu, avec leur image. */
export function addedFamilies(catalogue, makeKey, image) {
  const model = catalogue.families[0];
  const item = (n, variant_axes, windows, extra = {}) => ({
    characteristics: [], commercial_state: null, pack: null, public_item_key: makeKey("item", 900000 + n), public_media_refs: [], public_sell_price_windows: windows, status: "READY", variant_axes, ...extra,
  });
  const family = (n, slug, name, short, long, characteristics, axes, items) => ({
    axes, category_positions: [], characteristics, delivery_delay: "Trois semaines (inventé)", description_long: long, description_short: short, documents: [],
    first_published_at_utc: "2026-03-01T08:00:00Z", image_main_sha256: image, items, name, own_range: false, primary_category_key: model.primary_category_key,
    public_family_key: makeKey("family", 900000 + n), secondary_category_keys: [], seo_description: null, seo_title: null, slug, slug_aliases: [],
  });
  return [
    family(1, "mange-debout-recette", "Mange-debout Recette", "Table haute pliante inventée pour les réceptions.", "Produit inventé pour la recette.\nPlateau rond, hauteur 110 cm.",
      marks({ Hauteur: "110 cm", "Diamètre du plateau": "80 cm", Matière: "Polyéthylène", Poids: "9 kg" }),
      [{ axis_key: "conditionnement", label: "Conditionnement" }],
      [
        item(1, { conditionnement: "Unitaire" }, [price("R-RF-1", 1, 9, "39.00", "48.00"), price("R-RF-2", 10, null, "35.00", "48.00")]),
        item(2, { conditionnement: "10 achetés + 1 offert" }, [price("R-RF-3", 1, null, "390.00")], { pack: { free_units: 1, paid_units: 10 } }),
      ]),
    family(2, "table-183x76-recette", "Table pliante Recette 183 × 76 cm", "Table rectangulaire pliante inventée, plateau 183 × 76 cm, 6 à 8 places.", "Produit inventé pour la recette.\nSe range à plat.",
      marks({ "Dimensions du plateau": "183 × 76 cm", Hauteur: "74 cm", Matière: "Polyéthylène", Piètement: "Acier", Poids: "13 kg", "Charge admissible": "150 kg" }),
      [{ axis_key: "type", label: "Type" }, { axis_key: "accessoire", label: "Accessoire" }],
      [
        item(3, { accessoire: "rv-none", type: "Produit" }, [price("R-RF-4", 1, 9, "54.00"), price("R-RF-5", 10, null, "49.50")]),
        item(4, { accessoire: "Housse de transport (inventée)", type: "Accessoire" }, [price("R-RF-6", 1, null, "14.90")]),
      ]),
  ];
}

export function completeCatalogue(catalogue, { makeKey, payloadSha256 }) {
  const { ref } = addedMedia();
  const added = addedFamilies(catalogue, makeKey, ref.sha256);
  const items = added.reduce((n, f) => n + f.items.length, 0);
  const doc = structuredClone(catalogue);
  doc.families.push(...added);
  doc.media_refs.push(ref);
  doc.media_refs.sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1));
  doc.manifest_counts.media += 1;
  doc.manifest_counts.families += added.length;
  doc.manifest_counts.items += items;
  doc.coverage.ready_count += items;
  doc.coverage.source_universe_count += items;
  doc.payload_sha256 = payloadSha256(doc);
  return doc;
}

export function completeContent(content, { payloadSha256 }) {
  const doc = structuredClone(content);
  doc.shop.legal_notice = "Société Recette (inventée) · 00 rue Inventée · 00000 Val-Fictif · SIRET 000 000 000 00000";
  doc.pdf_layout = {
    blocks: ["images", "description", "caracteristiques", "prix", "coordonnees"], font: "Helvetica", extra_photos: 3, retention_days: 0,
    contact: "01 00 00 00 00 · contact@exemple.invalid\nUn conseiller inventé vous répond",
  };
  doc.payload_sha256 = payloadSha256(doc);
  return doc;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [source, target] = process.argv.slice(2);
  if (!source || !target) throw new Error("usage : node scripts/recette/completer-fiche.mjs <dossier du jeu> <dossier de sortie neuf>");
  if (existsSync(target)) throw new Error(`le dossier de sortie existe déjà : ${target}`);
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const require = createRequire(path.join(root, "/"));
  const dist = (file) => require(path.join(root, "c0v2/ts/dist", file));
  const jsonc = dist("c0/ts/src/jsonc.js"), { makeKey } = dist("c0/ts/src/identity.js"), snapshot = dist("c0v2/ts/src/snapshot.js"), content = dist("c0v2/ts/src/content.js");
  cpSync(source, target, { recursive: true });
  const rewrite = (name, complete, max) => {
    const file = path.join(target, name);
    const doc = JSON.parse(readFileSync(file, "utf8"));
    const out = Buffer.from(jsonc.canonicalBytes(complete(doc)));
    const problem = (max === "snapshot" ? snapshot : content).shapeProblem(jsonc.parseBytes(new Uint8Array(out), 1 << 26));
    if (problem !== null) throw new Error(`${name} refusé par le contrat : ${problem}`);
    writeFileSync(file, out);
  };
  mkdirSync(path.join(target, "media"), { recursive: true });
  for (const bytes of addedMedia().files) writeFileSync(path.join(target, "media", createHash("sha256").update(bytes).digest("hex")), bytes);
  rewrite("snapshot_v5.json", (d) => completeCatalogue(d, { makeKey, payloadSha256: snapshot.payloadSha256 }), "snapshot");
  rewrite("contenu_v5.json", (d) => completeContent(d, { payloadSha256: content.payloadSha256 }), "content");
  console.log(`jeu complété : ${target} (fiches /famille/mange-debout-recette et /famille/table-183x76-recette)`);
}
