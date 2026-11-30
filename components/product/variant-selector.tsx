"use client";

/**
 * Sélecteur de variante : un groupe de boutons radio par axe (`axes[]` du DTO, libellés du DTO), axes « type » en premier. Sélecteur à choix épinglés
 * (`lib/site-catalog/variant-choice.ts`) : seuls les clics de l'acheteur sont des choix ; une valeur sans variante publiée avec ces
 * choix est GRISÉE mais reste cliquable — le clic ajuste les autres axes sur une variante publiée réelle (aucune combinaison construite, C0 §8.3) et le dit ;
 * recliquer un choix le retire. La valeur réservée « pas de valeur » (option, accessoire sur un axe qui ne le concerne pas) n'est jamais montrée : aucune pastille, l'axe se lit alors
 * seulement par son titre ; ses autres valeurs restent cliquables et recalent. Famille mixte (décision de l'Owner, 110e série) : le sélecteur « Choix de l'accessoire »
 * est toujours affiché avec le nom de chaque accessoire, même s'il n'y en a qu'un, mais grisé et non sélectionnable (`aria-disabled`, texte qui dit pourquoi) tant que
 * « Type » ne vaut pas « Accessoire ». Clavier : flèches dans un groupe (radio natif), Tab entre groupes.
 */
import { useId, useState } from "react";
import { axisValue } from "@/components/site/format";
import { isColorAxis, pastilleStyle } from "@/lib/site-catalog/color-swatch";
import { ACCESSORY_AXIS, ACCESSORY_LABEL, accessoryLocked, adjustments, click, compatible, isShown, orderAxes, typeAxisOf, type Adjustment, type Pinned } from "@/lib/site-catalog/variant-choice";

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
  const typeAxis = typeAxisOf(options);
  const typeValue = typeAxis === undefined ? undefined : selected[typeAxis];
  const titleOf = (option: SelectorAxis) => (option.axis === ACCESSORY_AXIS ? ACCESSORY_LABEL : option.label);
  /** La pastille d'une valeur de l'axe coloris : celle de la première variante qui la porte. Jamais déduite du texte. */
  const tintOf = (axis: string, value: string) => {
    const carrier = items.find((i) => i.variant_axes[axis] === value);
    return pastilleStyle(carrier?.pastille, carrier?.teinte, carrier?.reflet);
  };
  const labelOf = (axis: string) => { const o = options.find((x) => x.axis === axis); return o ? titleOf(o) : axis; };

  /** Un clic (ou une flèche) sur `axis = value` : choix épinglé, ajustement des autres axes si besoin, ou retrait du choix. */
  function choose(axis: string, value: string) {
    const next = click(items, { key: selectedKey, pinned }, axis, value);
    setPinned(next.pinned);
    setAdjusted(next.key === selectedKey ? [] : adjustments(items, selectedKey, next.key, axis));
    if (next.key !== selectedKey) onSelect(next.key);
  }

  return (
    <div className="space-y-4" data-testid="variant-selector">
      {ordered.map((option) => {
        const current = selected[option.axis];
        const values = option.values.filter(isShown);
        if (values.length === 0) return null;
        const colorAxis = isColorAxis(option.axis, option.label);
        const withoutValue = items.some((i) => !isShown(i.variant_axes[option.axis]));
        const accessories = option.axis === ACCESSORY_AXIS; // jamais réduit à « seule option » : un seul accessoire suit la même règle
        const locked = accessoryLocked(option.axis, typeAxis, typeValue);
        if (values.length === 1 && !withoutValue && !accessories) {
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
        const greyed = locked ? [] : values.filter((v) => !compatible(items, pinned, option.axis, v));
        const hintId = `${base}-${option.axis}-hint`;
        const lockedText = "Choisissez « Accessoire » dans « Type » pour choisir un accessoire.";
        return (
          <fieldset key={option.axis} aria-describedby={locked || greyed.length > 0 ? hintId : undefined} data-axis={option.axis} data-locked={locked ? "true" : undefined}>
            <legend className="mb-2 text-sm font-medium">
              {titleOf(option)}
              {isShown(current) && <span className="font-normal text-ink-2"> : {axisValue(current)}</span>}
            </legend>
            <div className="flex flex-wrap gap-2">
              {values.map((value) => {
                const ok = !locked && compatible(items, pinned, option.axis, value);
                const id = `${base}-${option.axis}-${value}`;
                const tint = colorAxis ? tintOf(option.axis, value) : null;
                const swatchOnly = tint !== null; // décision de l'Owner : toute valeur peinte s'affiche en pastille seule, même quand deux pastilles se ressemblent
                const greyedTitle = "Aucune variante avec vos choix : cliquer ajustera les autres choix";
                return (
                  <label
                    key={value}
                    htmlFor={id}
                    title={locked ? lockedText : swatchOnly ? (ok ? axisValue(value) : `${axisValue(value)} : ${greyedTitle}`) : ok ? undefined : greyedTitle}
                    className={[
                      "relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[9px] border px-3 text-sm",
                      locked ? "cursor-not-allowed" : "cursor-pointer",
                      "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
                      locked
                        ? "border-dashed border-line bg-surface text-ink-3"
                        : current === value
                        ? "border-ink bg-ink font-medium text-white"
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
                      aria-disabled={locked ? "true" : undefined}
                      onChange={() => {
                        if (!locked) choose(option.axis, value); // grisé : non sélectionnable, le texte sous le groupe dit pourquoi
                      }}
                      onClick={() => {
                        if (!locked && current === value) choose(option.axis, value); // valeur déjà affichée : le clic l'épingle, ou retire le choix déjà épinglé
                      }}
                      className="sr-only"
                    />
                    {tint && (
                      <span aria-hidden="true" className={`${swatchOnly ? "h-6 w-6" : "mr-2 h-4 w-4"} shrink-0 rounded-full border border-line-strong${swatchOnly && current === value ? " ring-2 ring-white" : ""}`} style={tint} />
                    )}
                    {swatchOnly ? <span className="sr-only">{axisValue(value)}</span> : axisValue(value)}
                    {!ok && !locked && <span className="sr-only"> (aucune variante avec vos choix : un clic ajuste les autres choix)</span>}
                  </label>
                );
              })}
            </div>
            {locked && (
              <p id={hintId} className="mt-1.5 text-xs text-ink-2" data-testid="accessory-locked">
                {lockedText}
              </p>
            )}
            {greyed.length > 0 && (
              <p id={hintId} className="mt-1.5 text-xs text-ink-2">
                Grisé : aucune variante publiée{others.length > 0 ? <> avec {others.map((o) => `${o.label} « ${axisValue(pinned[o.axis]!)} »`).join(" et ")}</> : null} :{" "}
                {greyed.map(axisValue).join(", ")}. Un clic ajuste les autres choix.
              </p>
            )}
          </fieldset>
        );
      })}
      <p role="status" aria-live="polite" className="text-xs text-ink-2" data-testid="variant-adjusted">
        {adjusted.length > 0 && <>Autres choix ajustés pour garder une variante publiée : {adjusted.map((a) => (isShown(a.from) ? `${labelOf(a.axis)} « ${axisValue(a.from)} » → « ${axisValue(a.to)} »` : `${labelOf(a.axis)} « ${axisValue(a.to)} »`)).join(", ")}.</>}
      </p>
    </div>
  );
}
