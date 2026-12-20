import "@/components/product/product-sheet.css";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { FamilyBuyBox } from "@/components/product/family-buy-box";
import { Gallery } from "@/components/product/gallery";
import { familyPreview } from "@/lib/site-preview/family";

/** Q18-062 : la fiche publiée, avec ses vrais composants, pour un produit non créé. Aucun prix, panier, devis, PDF, donnée structurée ni lien vers une fiche. */
export function FamilyPreview({ id, doc }: { id: string; doc: Record<string, any> }) {
  const view = familyPreview(doc);
  const mediaBase = `/apercu/${id}/media`;
  const tabs = [
    ...(view.longText !== "" ? [{ id: "description", label: "Description", content: <p className="max-w-[95ch] whitespace-pre-line leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{view.longText}</p> }] : []),
    // Des noms seuls : l'aperçu ne porte aucun fichier.
    ...(view.documents.length > 0 ? [{ id: "documents", label: "Documents", content: <ul className="space-y-2 text-sm">{view.documents.map((d, n) => <li key={n} className="[overflow-wrap:anywhere]">{d.label}</li>)}</ul> }] : []),
  ];
  return (
    <div className="min-w-0" data-testid="family-preview">
      <p role="note" className="mb-4 rounded-[9px] border border-caution bg-white p-3 text-sm text-ink-2" data-testid="preview-banner">Aperçu : produit non publié. Cette page disparaît dans 30 minutes au plus.</p>
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, ...view.categoryPath.map((label) => ({ label })), { label: view.name }]} />
      <FamilyBuyBox
        apercu={{ mediaBase }}
        familyName={view.name}
        familySlug="apercu"
        description={view.summary}
        schema={view.schema}
        items={view.items}
        initialKey={view.openingKey}
        gallery={<Gallery familyName={view.name} images={view.images} mediaBase={mediaBase} />}
        delivery={view.delivery && <p className="text-sm" data-testid="delivery-delay">{view.delivery}</p>}
        tabs={tabs}
      />
    </div>
  );
}
