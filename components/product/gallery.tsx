"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MediaImage } from "@/components/site/media-image";
import { useShowImages } from "@/components/site/media-policy";
import { mediaPath, pickDerivative, type MediaView } from "@/lib/site-catalog/media-view";

/** `view` : les versions réduites de l'image (catalogue v2), quand elle en a (3.3). */
export type GalleryImage = { sha256: string; caption: string; view?: MediaView | null };

/** Médias du produit uniquement, dans leur ordre d'origine ; les visuels non montrables ne créent pas de vignettes. */
export function Gallery({ familyName, images, focusSha, mediaBase = "/media" }: {
  familyName: string; images: GalleryImage[];
  /** L'image de la variante choisie (3.6) : la galerie l'affiche ; `null` = retour à la vue principale. Posé par la fiche, jamais par l'écran de la galerie. */
  focusSha?: string | null;
  mediaBase?: string;
}) {
  const allowed = useShowImages();
  const [index, setIndex] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const visible = allowed ? images.filter((img) => Boolean(img.sha256)) : [];
  const active = index < visible.length ? index : 0;
  const current = visible[active];
  useEffect(() => {
    if (focusSha === undefined) return;
    const target = focusSha === null ? 0 : visible.findIndex((img) => img.sha256 === focusSha);
    setIndex(target >= 0 ? target : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSha]);
  // Cliquer l'image principale ouvre la plus grande version disponible (I11).
  const largest = current?.view ? pickDerivative(current.view.derivatives) : null;
  const openHref = current ? (largest && current.view ? mediaPath(largest.sha256, current.view.publicName) : `${mediaBase}/${current.sha256}`) : null;

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (visible.length < 2) return;
    let next: number;
    if (event.key === "ArrowRight") next = (active + 1) % visible.length;
    else if (event.key === "ArrowLeft") next = (active + visible.length - 1) % visible.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = visible.length - 1;
    else return;
    event.preventDefault();
    setIndex(next);
    buttons.current[next]?.focus();
  }

  // L3 (maquette V5, .gallery-stage) : le visuel tient dans le panneau à 7 % du bord ; le blanc des images se fond dans le gris (mix-blend-multiply).
  const art = "absolute inset-[7%] h-[86%] w-[86%] bg-transparent! object-contain mix-blend-multiply";
  const go = (next: number) => setIndex((next + visible.length) % visible.length);
  return (
    <div className="min-w-0" onKeyDown={navigate} role="group" aria-label={`Photos de ${familyName}`}>
      {/* V5, 02 §7.2 et L3 : panneau gris clair encadré de hauteur fixe (1.5, 1.35 sur mobile), visuel entier ; flèches et compteur dans le panneau, seulement s'il y a plusieurs photos. */}
      <figure tabIndex={visible.length > 1 ? 0 : undefined} className="relative aspect-[1.35] w-full border border-line bg-surface-subtle focus-visible:outline-offset-4 md:aspect-[1.5]" data-testid="gallery-stage">
        {openHref && current ? (
          <a href={openHref} target="_blank" rel="noopener" aria-label={`Ouvrir la photo de ${familyName} en grand`} className="absolute inset-0" data-testid="family-image-open">
            <MediaImage sha256={current.sha256} alt={familyName} view={current.view} base={mediaBase} eager sizes="(min-width: 1051px) 50vw, 100vw" className={art} testId="family-image" />
          </a>
        ) : (
          <MediaImage sha256={null} alt={familyName} className="h-full w-full" testId="family-image" />
        )}
        {visible.length > 1 && (
          <>
            <button type="button" onClick={() => go(active - 1)} aria-label="Image précédente" className="absolute left-2.5 top-1/2 grid h-[34px] w-[34px] -translate-y-1/2 place-items-center rounded-full border border-line bg-white text-ink shadow-sm hover:bg-surface" data-testid="gallery-prev">←</button>
            <button type="button" onClick={() => go(active + 1)} aria-label="Image suivante" className="absolute right-2.5 top-1/2 grid h-[34px] w-[34px] -translate-y-1/2 place-items-center rounded-full border border-line bg-white text-ink shadow-sm hover:bg-surface" data-testid="gallery-next">→</button>
            <span aria-hidden="true" className="tabular pointer-events-none absolute bottom-2.5 left-2.5 bg-white px-2 py-1 text-[11px] text-ink-2" data-testid="gallery-count">{active + 1} / {visible.length}</span>
            <figcaption className="sr-only" aria-live="polite">Photo {active + 1} sur {visible.length} : {current?.caption}</figcaption>
          </>
        )}
      </figure>
      {visible.length > 1 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Photos du produit">
          {visible.map((img, i) => (
            <li key={img.sha256}>
              <button
                ref={(element) => { buttons.current[i] = element; }}
                type="button"
                aria-pressed={i === active}
                aria-label={`Afficher la photo ${i + 1} de ${familyName}`}
                onClick={() => setIndex(i)}
                className={`block h-16 w-16 overflow-hidden bg-[#f4f4f5] p-1 ${i === active ? "border-[1.5px] border-ink" : "border border-line hover:border-line-strong"}`}
              >
                <MediaImage sha256={img.sha256} alt={familyName} width={320} base={mediaBase} className="h-full w-full bg-transparent! object-contain mix-blend-multiply" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
