import type { PdfLayout } from "@/lib/site-pdf/model";

export function PdfDownload({ familyKey, layout }: { familyKey: string; layout: PdfLayout | null }) {
  if (!layout) return null;
  // L3 (maquette V5 .pdp-utility .pdp-link) : lien texte avec icône, premier des actions de la fiche ; cible de 44 px, la marge négative garde la ligne visible de 34 px.
  return (
    <a href={`/api/site/families/${encodeURIComponent(familyKey)}/pdf`} download className="-my-[5px] inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-ink hover:text-brand" data-testid="family-pdf">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H6v18h12V7z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></svg>
      Fiche PDF
    </a>
  );
}
