"use client";

/**
 * Sélecteur de variante : un groupe de boutons radio par axe (`axes[]` du DTO, libellés du DTO), axes « type » en premier. Sélecteur à choix épinglés
 * (`lib/site-catalog/variant-choice.ts`) : seuls les clics de l'acheteur sont des choix ; une valeur sans variante publiée avec ces
 * choix est GRISÉE mais reste cliquable — le clic ajuste les autres axes sur une variante publiée réelle (aucune combinaison construite, C0 §8.3) et le dit ;
 * recliquer un choix le retire. La valeur réservée « pas de valeur » (option, accessoire sur un axe qui ne le concerne pas) n'est jamais montrée : aucune pastille, l'axe se lit alors
 * seulement par son titre ; ses autres valeurs restent cliquables et recalent. Famille mixte (décision de l'Owner, DA5 du 03/12) : la fiche ne passe ici que les axes
 * du produit, les accessoires se cochent sous le produit (`accessory-picker.tsx`). Clavier : flèches dans un groupe (radio natif), Tab entre groupes.
 */
import { useId, useState } from "react";
import { axisValue } from "@/components/site/format";
import { isColorAxis, pastilleStyle } from "@/lib/site-catalog/color-swatch";
import { adjustments, click, compatible, isShown, orderAxes, type Adjustment, type Pinned } from "@/lib/site-catalog/variant-choice";

export type SelectorAxis = { axis: string; label: string; values: string[] };
/** `pastille` : la valeur de « Pastille » de la variante, sinon de la famille (résolue par la fiche) ; absente = aucune pastille. `teinte`, `reflet` : la « Teinte » fine et le « Reflet » posés au même endroit. */
export type SelectorItem = { public_item_key: string; variant_axes: Record<string, string>; pastille?: string | undefined; teinte?: string | undefined; reflet?: string | undefined };

export function VariantSelector({
  options,
  items,
  selectedKey,
  onSelect,
}: {
  options: SelectorAxis[];
  items: SelectorItem[];
  selectedKey: string;
  onSelect: (itemKey: string) => void;
}) {
  const base = useId();
  const [pinned, setPinned] = useState<Pinned>({});
  const [adjusted, setAdjusted] = useState<Adjustment[]>([]);
  const selected = items.find((i) => i.public_item_key === selectedKey)?.variant_axes ?? {};
  if (options.length === 0) return null;
  const ordered = orderAxes(options);
  /** La pastille d'une valeur de l'axe coloris : celle de la première variante qui la porte. Jamais déduite du texte. */
  const tintOf = (axis: string, value: string) => {
    const carrier = items.find((i) => i.variant_axes[axis] === value);
    return pastilleStyle(carrier?.pastille, carrier?.teinte, carrier?.reflet);
  };
  const labelOf = (axis: string) => options.find((o) => o.axis === axis)?.label ?? axis;

  /** Un clic (ou une flèche) sur `axis = value` : choix épinglé, ajustement des autres axes si besoin, ou retrait du choix. */
  function choose(axis: string, value: string) {
    const next = click(items, { key: selectedKey, pinned }, axis, value);
    setPinned(next.pinned);
    setAdjusted(next.key === selectedKey ? [] : adjustments(items, selectedKey, next.key, axis));
    if (next.key !== selectedKey) onSelect(next.key);
  }

  return (
    // V5, 02 UX-C08 : une rangée par axe, légende à gauche (« Longueur : 120 cm », valeur en gras), options compactes à droite, filets légers.
    <div className="variant-grid grid min-w-0 gap-2.5 border-y border-[#dedfe1] py-3" data-testid="variant-selector">
      {ordered.map((option) => {
        const current = selected[option.axis];
        const values = option.values.filter(isShown);
        if (values.length === 0) return null;
        const colorAxis = isColorAxis(option.axis, option.label);
        const withoutValue = items.some((i) => !isShown(i.variant_axes[option.axis]));
        if (values.length === 1 && !withoutValue) {
          const tint = colorAxis ? tintOf(option.axis, values[0]!) : null;
          return (
            <p key={option.axis} className="text-sm">
              <span className="font-medium">{option.label}</span> : {tint && (
                <span aria-hidden="true" className="mr-2 inline-block h-4 w-4 rounded-full border border-line-strong align-middle" style={tint} />
              )}{axisValue(values[0]!)} <span className="text-ink-3">(seule option)</span>
            </p>
          );
        }
        const others = ordered.filter((o) => o.axis !== option.axis && pinned[o.axis] !== undefined);
        const greyed = values.filter((v) => !compatible(items, pinned, option.axis, v));
        const hintId = `${base}-${option.axis}-hint`;
        return (
          <fieldset key={option.axis} aria-describedby={greyed.length > 0 ? hintId : undefined} data-axis={option.axis} className="grid min-w-0 grid-cols-[minmax(90px,130px)_minmax(0,1fr)] items-center gap-2.5 md:grid-cols-[minmax(120px,168px)_minmax(0,1fr)]">
            <legend className="float-left w-full p-0 text-[13px] leading-[1.35] text-ink-2">
              {option.label}
              {isShown(current) && <span className="font-[650] text-ink"> : {axisValue(current)}</span>}
            </legend>
            <div className="flex flex-wrap gap-2">
              {values.map((value) => {
                const ok = compatible(items, pinned, option.axis, value);
                const id = `${base}-${option.axis}-${value}`;
                const tint = colorAxis ? tintOf(option.axis, value) : null;
                const swatchOnly = tint !== null; // décision de l'Owner : toute valeur peinte s'affiche en pastille seule, même quand deux pastilles se ressemblent
                const greyedTitle = "Aucune variante avec vos choix : cliquer ajustera les autres choix";
                return (
                  <label
                    key={value}
                    htmlFor={id}
                    title={swatchOnly ? (ok ? axisValue(value) : `${axisValue(value)} : ${greyedTitle}`) : ok ? undefined : greyedTitle}
                    className={[
                      "relative inline-flex min-h-[34px] min-w-[44px] cursor-pointer items-center justify-center rounded-[2px] border px-2.5 py-[5px] text-[13px] pointer-coarse:min-h-[44px]",
                      "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
                      current === value
                        ? "border-ink bg-[#eaeae8] font-medium text-ink"
                        : ok
                          ? "border-line-strong bg-white hover:border-ink-3"
                          : "border-dashed border-line-strong bg-surface text-ink-3 hover:border-ink-3",
                    ].join(" ")}
                  >
                    <input
                      id={id}
                      type="radio"
                      name={`${base}-${option.axis}`}
                      value={value}
                      checked={current === value}
                      data-compatible={ok ? "true" : "false"}
                      onChange={() => choose(option.axis, value)}
                      onClick={() => {
                        if (current === value) choose(option.axis, value); // valeur déjà affichée : le clic l'épingle, ou retire le choix déjà épinglé
                      }}
                      className="sr-only"
                    />
                    {tint && (
                      <span aria-hidden="true" className={`${swatchOnly ? "h-6 w-6" : "mr-2 h-4 w-4"} shrink-0 rounded-full border border-line-strong${swatchOnly && current === value ? " ring-1 ring-ink ring-offset-1" : ""}`} style={tint} />
                    )}
                    {swatchOnly ? <span className="sr-only">{axisValue(value)}</span> : axisValue(value)}
                    {!ok && <span className="sr-only"> (aucune variante avec vos choix : un clic ajuste les autres choix)</span>}
                  </label>
                );
              })}
            </div>
            {greyed.length > 0 && (
              <p id={hintId} className="col-span-full text-xs text-ink-2">
                Grisé : aucune variante publiée{others.length > 0 ? <> avec {others.map((o) => `${o.label} « ${axisValue(pinned[o.axis]!)} »`).join(" et ")}</> : null} :{" "}
                {greyed.map(axisValue).join(", ")}. Un clic ajuste les autres choix.
              </p>
            )}
          </fieldset>
        );
      })}
      <p role="status" aria-live="polite" className="text-xs text-ink-2 empty:hidden" data-testid="variant-adjusted">
        {adjusted.length > 0 && <>Autres choix ajustés pour garder une variante publiée : {adjusted.map((a) => (isShown(a.from) ? `${labelOf(a.axis)} « ${axisValue(a.from)} » → « ${axisValue(a.to)} »` : `${labelOf(a.axis)} « ${axisValue(a.to)} »`)).join(", ")}.</>}
      </p>
    </div>
  );
}
