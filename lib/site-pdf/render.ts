import PDFDocument from "pdfkit";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setImmediate } from "node:timers/promises";
import { printableText, type PdfBlock, type PdfInput, type PdfPhoto, type PdfVariant } from "./model";
import { unpricedReasonLabel } from "@/lib/site-catalog/unpriced-label";

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
class ImageFailure extends Error {
  readonly sha256: string;
  constructor(sha256: string) { super("IMAGE_SKIPPED"); this.sha256 = sha256; }
}
export interface PdfResult { bytes: Buffer; photoShas: string[]; skipped: { sha256: string; code: string }[] }

// Maquette 09 (fiche produit PDF publique V1) : A4 portrait, marges latérales 32 pt, en-tête rouge 74 pt, pied rouge, encres et filets de la DA.
const PAGE_W = 595.28, PAGE_H = 841.89, M = 32, CW = PAGE_W - 2 * M;
const HEADER_H = 74, FOOTER_H = 40, TOP = HEADER_H + 18, BOTTOM = FOOTER_H + 16;
const LIMIT = PAGE_H - BOTTOM;
const RED = "#CC1818", INK = "#1D252B", INK_2 = "#657078", RULE = "#DDE1E3", PAPER = "#F4F5F5", WHITE = "#FFFFFF";
const SUMMARY_MAX = 140;
const VISUAL_W = 302, MAIN_H = 183, THUMB_H = 66, GAP = 18, THUMB_W = (VISUAL_W - GAP) / 2;
const SIDE_X = M + VISUAL_W + GAP, SIDE_W = PAGE_W - M - SIDE_X;
const FONT = "Helvetica", BOLD = "Helvetica-Bold";
const T = (s: string) => printableText(s);

/** Le vrai logo public du site, lu une fois ; absent, la réserve blanche reste vide (jamais un logo dessiné à la place). */
let logoCache: Buffer | null | undefined;
function logo(): Buffer | null {
  if (logoCache === undefined) {
    try { logoCache = readFileSync(path.join(process.cwd(), "public", "logo-prodes.png")); } catch { logoCache = null; }
  }
  return logoCache;
}

type Doc = InstanceType<typeof PDFDocument>;

function drawHeader(doc: Doc, site: string | null, preview = false) {
  doc.save();
  doc.rect(0, 0, PAGE_W, HEADER_H).fill(RED);
  doc.rect(M, 12, 50, 50).fill(WHITE);
  const mark = logo();
  if (mark) { try { doc.image(mark, M + 2, 14, { fit: [46, 46], align: "center", valign: "center" }); } catch { /* logo illisible : réserve vide */ } }
  doc.fillColor(WHITE).font(BOLD).fontSize(20).text("PRODES", M + 64, 18, { lineBreak: false });
  doc.font(BOLD).fontSize(9).text("FICHE PRODUIT", M + 64, 44, { lineBreak: false, characterSpacing: 1.2 });
  // Q18-012 : la mention du contrat (§4.6) et de la page d'aperçu, sur chaque page.
  if (preview) doc.font(BOLD).fontSize(11).text(T("Aperçu : produit non publié"), M + 200, 22, { width: CW - 200, align: "right", lineBreak: false });
  if (site) doc.font(FONT).fontSize(9).text(T(site), M + 200, 44, { width: CW - 200, align: "right", lineBreak: false });
  doc.restore();
  doc.fillColor(INK).font(FONT);
}

/**
 * Le texte du contact dans le pied (deux lignes au plus) : les lignes saisies si elles tiennent, sinon jointes par « · ». `null` : il ne tient pas, il est
 * imprimé en section, jamais tronqué.
 */
function footerContact(doc: Doc, contact: string): string | null {
  doc.font(FONT).fontSize(7.5);
  const kept = T(contact.replace(/\s*\n+\s*/g, "\n"));
  return [kept, kept.replace(/\n/g, " · ")].find((text) => doc.heightOfString(text, { width: CW - 90 }) <= 20) ?? null;
}

function drawFooters(doc: Doc, contact: string | null) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // écrire dans la marge basse sans ajouter de page
    doc.save();
    doc.rect(0, PAGE_H - FOOTER_H, PAGE_W, FOOTER_H).fill(RED);
    doc.fillColor(WHITE).font(FONT).fontSize(7.5);
    if (contact) doc.text(contact, M, PAGE_H - FOOTER_H + 10, { width: CW - 90, height: 22 });
    doc.font(BOLD).fontSize(8).text(`Page ${i - range.start + 1} / ${range.count}`, PAGE_W - M - 80, PAGE_H - FOOTER_H + 16, { width: 80, align: "right", lineBreak: false });
    doc.restore();
    doc.page.margins.bottom = bottom;
  }
}

/** Une tentative bornée : les octets excédentaires sont jetés immédiatement, jamais gardés en cache. */
async function render(input: PdfInput, photos: PdfPhoto[], skipped: PdfResult["skipped"]): Promise<{ bytes: Buffer | null; photoShas: string[] }> {
  const doc = new PDFDocument({ size: "A4", margins: { top: TOP, bottom: BOTTOM, left: M, right: M }, bufferPages: true, compress: true, info: { Title: printableText(input.name) } });
  let size = 0;
  let exceeded = false;
  const chunks: Buffer[] = [];
  const photoShas: string[] = [];
  const finished = new Promise<Buffer | null>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_PDF_BYTES) { exceeded = true; chunks.length = 0; }
      else if (!exceeded) chunks.push(chunk);
    });
    doc.once("end", () => { const bytes = exceeded ? null : Buffer.concat(chunks, size); chunks.length = 0; resolve(bytes); });
    doc.once("error", reject);
  });
  // L'écouteur est branché avant toute écriture ; les erreurs asynchrones restent observées.
  void finished.catch(() => undefined);

  const has = (block: PdfBlock) => input.layout.blocks.includes(block);
  const site = input.site ?? null;
  // Chaque page (y compris celles qu'ouvre un long texte) reçoit l'en-tête ; le pied et la pagination sont posés à la fin.
  doc.on("pageAdded", () => { drawHeader(doc, site, input.preview); doc.x = M; doc.y = TOP; });
  const room = (h: number) => { if (doc.y + h > LIMIT) doc.addPage(); };
  const contact = has("coordonnees") && input.layout.contact ? input.layout.contact.replace(/\r\n?/g, "\n").trim() || null : null;
  const footerText = contact === null ? null : footerContact(doc, contact);

  const sectionTitle = (text: string, next: number) => {
    room(34 + next);
    const y = doc.y + 8;
    doc.rect(M, y + 1, 3, 14).fill(RED);
    doc.fillColor(INK).font(BOLD).fontSize(12).text(T(text), M + 10, y, { width: CW - 10 });
    doc.x = M; doc.y = y + 24;
  };

  /** Une image dans un cadre neutre ; une image illisible abandonne la tentative (pdfkit peut avoir laissé une référence non terminée). */
  const placeImage = (photo: PdfPhoto, bytes: Uint8Array, x: number, y: number, w: number, h: number) => {
    doc.rect(x, y, w, h).fill(PAPER);
    try {
      doc.image(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), x, y, { fit: [w, h], align: "center", valign: "center" });
      photoShas.push(photo.sha256);
    } catch {
      throw new ImageFailure(photo.sha256);
    }
  };

  try {
    drawHeader(doc, site, input.preview);
    doc.font(FONT);
    let y = TOP;
    if (input.crumbs && input.crumbs.length > 0) {
      doc.fillColor(INK_2).fontSize(8).text(T(input.crumbs.join(" › ")), M, y, { width: CW });
      y = doc.y + 6;
    }
    doc.fillColor(INK).font(BOLD).fontSize(24).text(T(input.name), M, y, { width: CW });
    y = doc.y + 2;
    const variants = input.variants ?? [];
    // Le renvoi au tableau n'est écrit que si le tableau est imprimé (bloc prix affiché).
    const sub = variants.length === 1 && !input.preview ? `Référence ${variants[0]!.reference}` : variants.length > 1 ? `${variants.length} variantes${has("prix") && !input.preview ? " · références dans le tableau des prix" : ""}` : "";
    if (sub) { doc.fillColor(INK_2).font(FONT).fontSize(10).text(T(sub), M, y, { width: CW }); y = doc.y; }
    y += 14;

    // Visuel : principale puis deux complémentaires, dans l'ordre des photos retenues.
    const loaded: { photo: PdfPhoto; bytes: Uint8Array }[] = [];
    if (has("images")) {
      for (const photo of photos) {
        const bytes = await photo.load();
        if (!bytes) { skipped.push({ sha256: photo.sha256, code: "MEDIA_MISSING" }); continue; }
        loaded.push({ photo, bytes });
      }
    }
    const visual = loaded.length > 0;
    const top = y;
    let leftBottom = top;
    if (visual) {
      placeImage(loaded[0]!.photo, loaded[0]!.bytes, M, top, VISUAL_W, MAIN_H);
      leftBottom = top + MAIN_H;
      for (let i = 1; i < Math.min(3, loaded.length); i++) {
        placeImage(loaded[i]!.photo, loaded[i]!.bytes, M + (i - 1) * (THUMB_W + GAP), top + MAIN_H + GAP, THUMB_W, THUMB_H);
        leftBottom = top + MAIN_H + GAP + THUMB_H;
      }
      await setImmediate();
    }

    // Bloc essentiel : résumé, prix public, caractéristiques clés — chacun seulement si son bloc est affiché. Il ne se pagine jamais :
    // un résumé plus haut que SUMMARY_MAX passe en section « Présentation » (paginée) ; le cadre du prix (libellé + montant) est insécable
    // et, s'il ne tient pas sous le reste, il ouvre le corps ; une caractéristique clé qui ne tient pas est omise (toutes sont dans la section).
    const sx = visual ? SIDE_X : M, sw = visual ? SIDE_W : CW;
    let sy = top;
    const summary = has("description") && input.summary ? input.summary : "";
    doc.font(FONT).fontSize(10);
    const summaryInBlock = summary !== "" && doc.heightOfString(T(summary), { width: sw, lineGap: 1.5 }) <= SUMMARY_MAX;
    if (summaryInBlock) {
      doc.fillColor(INK).font(FONT).fontSize(10).text(T(summary), sx, sy, { width: sw, lineGap: 1.5 });
      sy = doc.y + 12;
    }
    // Lot E2 : les deux états commerciaux prennent le libellé commun ; « Sur devis » et « Sur demande » (pas de fenêtre en cours) restent ceux du PDF
    // (tests/pdf/v1.test.mjs:94), écart avec « Prix non disponible » de la carte noté par EC le 18/12, à trancher.
    const unpriced = input.unpriced === "QUOTE_ONLY" ? "Sur devis" : input.unpriced === "UNAVAILABLE" ? "Sur demande" : input.unpriced ? unpricedReasonLabel(input.unpriced) : null;
    const main = has("prix") ? input.price ?? unpriced : null;
    const priceBox = (x: number, y: number, w: number) => {
      doc.font(BOLD).fontSize(15);
      const h = doc.heightOfString(T(main!), { width: w - 20 }) + 34;
      doc.rect(x, y, w, h).fill(PAPER);
      doc.fillColor(INK_2).font(FONT).fontSize(8).text("PRIX PUBLIC", x + 10, y + 9, { width: w - 20, characterSpacing: 0.6 });
      doc.fillColor(INK).font(BOLD).fontSize(15).text(T(main!), x + 10, y + 22, { width: w - 20 });
      return h;
    };
    const priceHeight = (w: number) => { doc.font(BOLD).fontSize(15); return doc.heightOfString(T(main!), { width: w - 20 }) + 34; };
    let priceDeferred = false;
    if (main) {
      if (sy + priceHeight(sw) <= LIMIT) sy += priceBox(sx, sy, sw) + 12;
      else priceDeferred = true;
    }
    if (has("caracteristiques") && input.characteristics.length > 0 && !priceDeferred) {
      for (const c of input.characteristics.slice(0, 4)) {
        doc.font(FONT).fontSize(8); const a = doc.heightOfString(T(c.label), { width: sw });
        doc.font(FONT).fontSize(10); const b = doc.heightOfString(T(c.value), { width: sw });
        if (sy + a + 1 + b > LIMIT) break;
        doc.fillColor(INK_2).font(FONT).fontSize(8).text(T(c.label), sx, sy, { width: sw });
        doc.fillColor(INK).font(FONT).fontSize(10).text(T(c.value), sx, doc.y + 1, { width: sw });
        sy = doc.y + 7;
      }
    }
    doc.x = M;
    doc.y = Math.max(leftBottom, sy, top) + 10;
    if (doc.y > LIMIT) doc.addPage();
    if (priceDeferred) { room(priceHeight(CW)); const y0 = doc.y; doc.y = y0 + priceBox(M, y0, CW) + 12; doc.x = M; }

    for (const block of input.layout.blocks) {
      if (exceeded) break;
      if (block === "images" && loaded.length > 3) {
        const w = (CW - 2 * GAP) / 3, h = 124;
        sectionTitle("Autres vues", h);
        for (let i = 3; i < loaded.length; i += 3) {
          room(h);
          const y = doc.y;
          for (let n = 0; n < 3 && i + n < loaded.length; n++) placeImage(loaded[i + n]!.photo, loaded[i + n]!.bytes, M + n * (w + GAP), y, w, h);
          doc.x = M; doc.y = y + h + GAP;
          await setImmediate();
        }
      } else if (block === "description" && (input.description || (summary !== "" && !summaryInBlock))) {
        if (summary !== "" && !summaryInBlock) {
          sectionTitle("Présentation", 30);
          doc.fillColor(INK).font(FONT).fontSize(10).text(T(summary), M, doc.y, { width: CW, lineGap: 1.5 });
          doc.x = M; doc.y += 6;
        }
        if (!input.description) continue;
        sectionTitle("Description", 30);
        doc.fillColor(INK).font(FONT).fontSize(10).text(T(input.description), M, doc.y, { width: CW, lineGap: 1.5, paragraphGap: 6 });
        doc.x = M; doc.y += 6;
      } else if (block === "caracteristiques" && (input.characteristics.length > 0 || variants.some((v) => v.characteristics))) {
        const firstVariant = variants.find((v) => v.characteristics);
        sectionTitle("Caractéristiques techniques", input.characteristics.length > 0 ? gridRowHeight(doc, input.characteristics.slice(0, 3)) : variantBlockHeight(doc, firstVariant!));
        characteristicsGrid(doc, input.characteristics, room);
        for (const v of variants) {
          if (!v.characteristics) continue;
          room(variantBlockHeight(doc, v)); // le nom de la variante ne reste jamais seul en bas de page
          doc.fillColor(INK).font(BOLD).fontSize(9).text(T(variantName(v)), M, doc.y + 4, { width: CW });
          doc.x = M; doc.y += 4;
          characteristicsGrid(doc, v.characteristics, room);
        }
      } else if (block === "prix") {
        if (variants.length > 0) {
          sectionTitle(noAmounts(variants, input.preview) ? "Variantes" : "Variantes et prix de vente", tableStartHeight(doc, variants, input.preview));
          priceTable(doc, variants, "Variante", input.preview);
        }
        const accessories = input.accessories ?? [];
        if (accessories.length > 0) {
          sectionTitle("Accessoires compatibles", tableStartHeight(doc, accessories, input.preview));
          priceTable(doc, accessories, "Accessoire", input.preview);
        }
        const priced = input.price !== null || [...variants, ...accessories].some((v) => v.rows.some((r) => r.amount !== null));
        const lines = [
          ...(input.delivery ? [input.delivery] : []),
          ...(priced ? [`Prix publics au ${new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${input.priceDay}T12:00:00Z`))} - prix susceptible d'évoluer.`] : []),
        ];
        if (lines.length > 0) {
          sectionTitle("Conditions commerciales", 16 * lines.length);
          for (const line of lines) { room(16); doc.fillColor(INK).font(FONT).fontSize(10).text(T(line), M, doc.y, { width: CW }); doc.y += 4; }
          doc.x = M;
        }
      } else if (block === "coordonnees" && contact && footerText === null) {
        sectionTitle("Coordonnées", 30);
        doc.fillColor(INK).font(FONT).fontSize(10).text(T(contact), M, doc.y, { width: CW });
        doc.x = M;
      }
    }
    const legal = input.legal?.replace(/\r\n?/g, "\n").trim();
    if (legal && !exceeded) {
      sectionTitle("Informations légales", 24);
      doc.fillColor(INK_2).font(FONT).fontSize(8).text(T(legal), M, doc.y, { width: CW, lineGap: 1, paragraphGap: 4 });
      doc.x = M;
    }
    drawFooters(doc, footerText);
    doc.end();
    return { bytes: await finished, photoShas };
  } catch (error) {
    doc.destroy();
    chunks.length = 0;
    throw error;
  }
}

/** La hauteur d'une rangée de la grille (trois colonnes au plus), filet compris. */
function gridRowHeight(doc: Doc, row: PdfInput["characteristics"]): number {
  const w = (CW - 2 * 16) / 3;
  return Math.max(...row.map((c) => {
    doc.font(FONT).fontSize(8); const a = doc.heightOfString(T(c.label), { width: w });
    doc.font(FONT).fontSize(11); return a + 2 + doc.heightOfString(T(c.value), { width: w });
  })) + 12;
}

const variantName = (v: PdfVariant): string => [v.reference, v.label].filter(Boolean).join(" · ");

/** Le nom d'une variante et sa première rangée de caractéristiques : ce qui ne se sépare pas. */
function variantBlockHeight(doc: Doc, v: PdfVariant): number {
  doc.font(BOLD).fontSize(9);
  return 8 + doc.heightOfString(T(variantName(v)), { width: CW }) + gridRowHeight(doc, v.characteristics!.slice(0, 3));
}

/** Trois colonnes, libellé 8 pt, valeur 11 pt ; une rangée ne se coupe jamais entre deux pages. */
function characteristicsGrid(doc: Doc, list: PdfInput["characteristics"], room: (h: number) => void) {
  const w = (CW - 2 * 16) / 3;
  for (let i = 0; i < list.length; i += 3) {
    const row = list.slice(i, i + 3);
    const h = gridRowHeight(doc, row);
    room(h);
    const y = doc.y;
    row.forEach((c, n) => {
      const x = M + n * (w + 16);
      doc.fillColor(INK_2).font(FONT).fontSize(8).text(T(c.label), x, y, { width: w });
      doc.fillColor(INK).font(FONT).fontSize(11).text(T(c.value), x, doc.y + 2, { width: w });
    });
    doc.moveTo(M, y + h - 5).lineTo(M + CW, y + h - 5).lineWidth(0.5).strokeColor(RULE).stroke();
    doc.x = M; doc.y = y + h;
  }
}

/** Aperçu seulement (Q18-012) : ni palier ni état commercial, donc rien à mettre en face des noms. */
const noAmounts = (list: readonly PdfVariant[], preview: boolean | undefined): boolean => preview === true && list.every((v) => v.rows.length === 0 && !v.state);

/** Sans aucun prix ni état à écrire (aperçu), les colonnes « Quantité » et « Prix de vente » resteraient vides : elles ne sont pas dessinées. */
function priceColumns(variants: readonly PdfVariant[], preview: boolean | undefined) {
  const bare = noAmounts(variants, preview);
  return [{ x: M, w: preview ? 0 : 74 }, { x: preview ? M : M + 78, w: bare ? CW : preview ? 292 : 214 }, { x: M + 296, w: preview && variants.every((v) => v.rows.length === 0) ? 0 : 82 }, { x: M + 382, w: bare ? 0 : CW - 382 }];
}

function tableLabel(v: PdfVariant): string {
  // La Factory écrit une offre « N achetés + M offerts » comme valeur du conditionnement : la redire sous « Offre : » doublait la ligne.
  const said = v.offer !== null && v.label.split(" · ").some((part) => part.endsWith(`: ${v.offer}`));
  return [v.label, v.offer && !said ? `Offre : ${v.offer}` : ""].filter(Boolean).join("\n") || "-";
}

// Un lot (axe de conditionnement ou offre X+Y publiée) a le prix du lot : jamais « / unité ».
const unitText = (v: PdfVariant, r: PdfVariant["rows"][number]): string => (r.amount === null ? r.status ?? "" : v.pack || v.offer ? r.amount : `${r.amount} / unité`);

function priceRowHeight(doc: Doc, cols: ReturnType<typeof priceColumns>, label: string, r: PdfVariant["rows"][number], unit: string, withLabel: boolean): number {
  doc.font(FONT).fontSize(9);
  return Math.max(withLabel ? doc.heightOfString(T(label), { width: cols[1]!.w - 8 }) : 0, doc.heightOfString(T(r.quantity), { width: cols[2]!.w - 8 }), doc.heightOfString(T(unit), { width: cols[3]!.w - 8 }) + (r.reference ? 11 : 0), 11) + 10;
}

/** L'en-tête gris et la première ligne : le titre d'un tableau ne part pas sans eux. */
function tableStartHeight(doc: Doc, variants: readonly PdfVariant[], preview: boolean | undefined): number {
  const v = variants[0]!, r = v.rows[0];
  return 20 + (r ? priceRowHeight(doc, priceColumns(variants, preview), tableLabel(v), r, unitText(v, r), true) : 20);
}

/** Table des variantes : en-tête gris répété à chaque page, une ligne de palier n'est jamais coupée, la référence est redite en haut de page. */
function priceTable(doc: Doc, variants: PdfVariant[], column = "Variante", preview = false) {
  // Aperçu d'un produit non créé : pas de colonne « Référence », sa largeur revient au nom.
  const bare = noAmounts(variants, preview);
  const cols = priceColumns(variants, preview);
  const head = () => {
    const y = doc.y;
    doc.rect(M, y, CW, 20).fill(PAPER);
    doc.fillColor(INK_2).font(BOLD).fontSize(8);
    ["Référence", column, "Quantité", "Prix de vente"].forEach((t, i) => cols[i]!.w > 0 && doc.text(t, cols[i]!.x + 4, y + 6, { width: cols[i]!.w - 8, align: i === 3 ? "right" : "left", lineBreak: false }));
    doc.x = M; doc.y = y + 20;
  };
  head();
  for (const v of variants) {
    const label = tableLabel(v);
    v.rows.forEach((r, n) => {
      const unit = unitText(v, r);
      // La référence et la variante sont imprimées sur la première ligne de la variante et redites en haut de page : la hauteur en tient compte.
      const height = (withLabel: boolean) => priceRowHeight(doc, cols, label, r, unit, withLabel);
      let first = n === 0;
      let h = height(first);
      if (doc.y + h > LIMIT) { doc.addPage(); head(); first = true; h = height(true); }
      const y = doc.y;
      doc.fillColor(INK).font(first ? BOLD : FONT).fontSize(9);
      if (first && !preview) doc.text(T(v.reference), cols[0]!.x + 4, y + 5, { width: cols[0]!.w - 8 });
      doc.font(FONT);
      if (first) doc.text(T(label), cols[1]!.x + 4, y + 5, { width: cols[1]!.w - 8 });
      doc.text(T(r.quantity), cols[2]!.x + 4, y + 5, { width: cols[2]!.w - 8 });
      doc.fillColor(r.amount === null ? INK_2 : INK).font(r.amount === null ? FONT : BOLD).text(T(unit), cols[3]!.x + 4, y + 5, { width: cols[3]!.w - 8, align: "right" });
      if (r.reference) doc.fillColor(INK_2).font(FONT).fontSize(8).text(T(`au lieu de ${r.reference}`), cols[3]!.x + 4, doc.y + 1, { width: cols[3]!.w - 8, align: "right" });
      const last = n === v.rows.length - 1;
      doc.moveTo(M, y + h).lineTo(M + CW, y + h).lineWidth(last ? 0.8 : 0.4).strokeColor(RULE).stroke();
      doc.x = M; doc.y = y + h;
    });
    if (v.rows.length === 0) {
      if (doc.y + 20 > LIMIT) { doc.addPage(); head(); }
      const y = doc.y;
      doc.fillColor(INK).font(BOLD).fontSize(9);
      if (!preview) doc.text(T(v.reference), cols[0]!.x + 4, y + 5, { width: cols[0]!.w - 8 });
      doc.font(FONT).text(T(label), cols[1]!.x + 4, y + 5, { width: cols[1]!.w - 8 });
      const absent = v.state ?? (preview ? "" : "Prix sur demande");
      if (!bare) doc.fillColor(INK_2).text(T(absent), cols[3]!.x + 4, y + 5, { width: cols[3]!.w - 8, align: "right" });
      doc.x = M; doc.y = Math.max(doc.y, y + 20);
    }
  }
}

/** Retire les dernières photos jusqu'au plafond, principale comprise si nécessaire. Helvetica seule, sans police embarquée. */
export async function buildFamilyPdf(input: PdfInput): Promise<PdfResult> {
  const skipped: PdfResult["skipped"] = [];
  const candidates = input.layout.blocks.includes("images") ? input.photos.slice(0, 1 + input.layout.extra_photos) : [];
  const photos = candidates.filter(photo => {
    if (photo.mime === "image/jpeg" || photo.mime === "image/png") return true;
    skipped.push({ sha256: photo.sha256, code: photo.mime === "image/webp" ? "WEBP_SKIPPED" : "FORMAT_SKIPPED" });
    return false;
  });
  for (;;) {
    let result: Awaited<ReturnType<typeof render>>;
    try { result = await render(input, photos, skipped); }
    catch (error) {
      if (!(error instanceof ImageFailure)) throw error;
      skipped.push({ sha256: error.sha256, code: "IMAGE_SKIPPED" });
      const index = photos.findIndex(p => p.sha256 === error.sha256);
      photos.splice(index, 1);
      continue;
    }
    if (result.bytes !== null) return { bytes: result.bytes, photoShas: result.photoShas, skipped };
    const removed = photos.pop();
    if (!removed) throw new Error("PDF_TEXT_TOO_LARGE"); // Les textes du catalogue sont bornés par C0.
    skipped.push({ sha256: removed.sha256, code: "SIZE_SKIPPED" });
  }
}
