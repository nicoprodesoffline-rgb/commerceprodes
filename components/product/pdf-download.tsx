import type { PdfLayout } from "@/lib/site-pdf/model";

export function PdfDownload({ familyKey, layout }: { familyKey: string; layout: PdfLayout | null }) {
  if (!layout) return null;
  // Q18-016 : « Fiche produit », un bouton encadré du groupe d'actions posé sous l'encadré d'achat (cible de 44 px).
  return (
    <a href={`/api/site/families/${encodeURIComponent(familyKey)}/pdf`} download className="inline-flex min-h-[44px] items-center gap-2 rounded-[2px] border border-ink bg-white px-4 text-[13px] font-semibold text-ink hover:bg-surface" data-testid="family-pdf">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H6v18h12V7z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></svg>
      Fiche produit
    </a>
  );
}
