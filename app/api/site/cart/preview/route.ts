import { withCatalog } from "@/lib/site-business/http";
import { previewCart } from "@/lib/site-business/validate";
import { cartMinimum } from "@/lib/site-business/cart-minimum";
import { commercialStateOf } from "@/lib/site-catalog/commercial-state";

export const dynamic = "force-dynamic";

/**
 * Aperçu de panier : `selectPrice` C0 par ligne, à l'instant serveur, sur la génération servie.
 * Aucune écriture. Le client affiche CE résultat ; devis et commande le revalident.
 * Cercle 9, 9.8 : `minimum_quantity` quand le plus petit palier publié dépasse 1.
 * Lot E1 : `commercial_state` quand l'article servi est « sur demande » ou « indisponible » (aucune fenêtre : la ligne n'est pas chiffrée, le devis reste permis).
 * Cercle 5, 5.7 : chaque ligne d'un lot porte `lot` (« 10 achetés + 2 offerts »), lu dans le catalogue servi ; le prix reste celui du lot.
 */
export async function POST(req: Request) {
  return withCatalog(req, ({ catalog, nowUtc, bytes }) => {
    const r = previewCart({ bytes, generation: catalog.c0Generation, catalogueSequence: catalog.meta.catalogue_sequence, nowUtc });
    const lines = r.body.lines.map((line) => {
      const hit = typeof line.public_item_key === "string" ? catalog.resolveItem(line.public_item_key) : null;
      const pack = hit !== null && hit.kind === "PUBLISHED" ? hit.item.pack : undefined;
      // Cercle 9, 9.8 : le minimum de commande est le plus petit palier publié (la Factory l'aligne sur le PCB) ; le panier le nomme.
      const minimum = hit !== null && hit.kind === "PUBLISHED" ? cartMinimum(hit.item.windows.map((w) => w.quantity_min)) : undefined;
      const state = hit !== null && hit.kind === "PUBLISHED" ? commercialStateOf(hit.item) : null;
      const withMinimum = minimum !== undefined ? { ...line, minimum_quantity: minimum } : line;
      const withState = state === null ? withMinimum : { ...withMinimum, commercial_state: state };
      return pack === undefined ? withState : { ...withState, lot: { bought: pack.paid_units, free: pack.free_units } };
    });
    return { status: r.status, body: { ...r.body, lines } };
  }, "/api/site/cart/preview");
}
