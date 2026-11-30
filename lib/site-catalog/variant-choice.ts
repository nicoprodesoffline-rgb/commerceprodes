/**
 * Choix de variante sur la fiche : un sélecteur par axe, des CHOIX EXPLICITES (épinglés) qui seuls décident
 * quelles valeurs des autres axes sont compatibles ; une valeur incompatible reste cliquable et RECALE sur une variante PUBLIÉE réelle (jamais une
 * combinaison inventée, C0 §8.3) ; recliquer un choix le retire. Fonctions pures, sans dépendance : testées sans navigateur.
 * La variante affichée au départ (première, ou celle de `?article=`) n'est PAS un choix.
 * Valeur réservée `rv-none` (« pas de valeur », publiée par la Factory pour une option ou un accessoire sur un axe qui ne le concerne pas) : jamais affichée, jamais une
 * pastille, ne rend aucune valeur de l'axe compatible et ne respecte aucun choix épinglé sur cet axe ; on l'atteint par l'axe « type » ou par la sélection initiale.
 */
export const NO_VALUE = "rv-none";
/** Vrai pour une valeur qui se montre à l'acheteur (ni vide, ni la valeur réservée « pas de valeur »). */
export const isShown = (value: string | undefined): value is string => value !== undefined && value !== "" && value !== NO_VALUE;

export type ChoiceItem = { public_item_key: string; variant_axes: Record<string, string> };
export type Pinned = Record<string, string>;
export type ChoiceState = { key: string; pinned: Pinned };
export type Adjustment = { axis: string; from: string; to: string };

const axesOf = (items: readonly ChoiceItem[]): string[] => {
  const out: string[] = [];
  for (const item of items) for (const axis of Object.keys(item.variant_axes)) if (!out.includes(axis)) out.push(axis);
  return out;
};
const valueOf = (item: ChoiceItem, axis: string): string => item.variant_axes[axis] ?? "";
const fold = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

const isTypeAxis = (o: { axis: string; label: string }): boolean => fold(o.label).startsWith("type") || fold(o.axis).startsWith("type");

/** Axes dont le nom (ou l'identifiant) commence par « type » : ils disent la nature du produit et passent en premier ; partition STABLE. */
export function orderAxes<T extends { axis: string; label: string }>(options: readonly T[]): T[] {
  return [...options.filter(isTypeAxis), ...options.filter((o) => !isTypeAxis(o))];
}

/** L'identifiant de l'axe « Type » d'une famille mixte, écrit par la Factory (« Produit » ou « Accessoire »). */
export const TYPE_AXIS = "type";

/**
 * L'axe « Type » d'une famille mixte, reconnu par son identifiant EXACT, ou `undefined`. Un axe produit comme « Type de siège » (`type_assise`) passe en tête
 * par `orderAxes` mais ne dit pas la nature produit / accessoire : il n'ouvre ni ne grise rien.
 */
export function typeAxisOf(options: readonly { axis: string }[]): string | undefined {
  return options.some((o) => o.axis === TYPE_AXIS) ? TYPE_AXIS : undefined;
}

/** La valeur de l'axe « type » qui désigne le produit principal (publiée telle quelle par la Factory : « Produit » ou « Accessoire »). */
export const MAIN_TYPE = "Produit";

/**
 * Les Items du produit principal : ceux dont l'axe « type » vaut « Produit ». La fiche s'ouvre sur l'un d'eux (décision de l'Owner, 109e série), jamais
 * sur le premier Item venu : les Items arrivent triés par identifiant, un accessoire peut venir avant. Sans axe type, ou sans aucun « Produit » : tous.
 */
export function mainItems<T extends ChoiceItem>(items: readonly T[], typeAxis: string | undefined): readonly T[] {
  const main = typeAxis === undefined ? [] : items.filter((i) => valueOf(i, typeAxis) === MAIN_TYPE);
  return main.length > 0 ? main : items;
}

/** L'axe que la Factory écrit pour les accessoires d'une famille mixte : « rv-none » pour un produit, le nom de l'accessoire pour un accessoire. */
export const ACCESSORY_AXIS = "accessoire";
/** La valeur de l'axe « type » d'un accessoire. */
export const ACCESSORY_TYPE = "Accessoire";
/** Le titre du sélecteur des accessoires sur la fiche (décision de l'Owner, 110e série), quel que soit le libellé publié. */
export const ACCESSORY_LABEL = "Choix de l'accessoire";

/**
 * Vrai quand le sélecteur des accessoires est GRISÉ (décision de l'Owner, 110e série) : il est toujours affiché, avec le nom de chaque accessoire, pour que
 * l'acheteur voie ce qui existe, mais il n'est sélectionnable qu'une fois « Accessoire » choisi dans « Type ». Même règle avec un seul accessoire.
 */
export function accessoryLocked(axis: string, typeAxis: string | undefined, typeValue: string | undefined): boolean {
  return axis === ACCESSORY_AXIS && typeAxis !== undefined && typeValue !== ACCESSORY_TYPE;
}

/** Oui s'il existe un Item publié qui porte `value` sur `axis` ET tous les choix épinglés des AUTRES axes. Aucun choix : toute valeur qui existe l'est. */
export function compatible(items: readonly ChoiceItem[], pinned: Pinned, axis: string, value: string): boolean {
  return isShown(value) && items.some((i) => valueOf(i, axis) === value && respects(i, pinned, axis));
}

const respects = (item: ChoiceItem, pinned: Pinned, except: string): boolean =>
  Object.entries(pinned).every(([k, v]) => k === except || valueOf(item, k) === v);

/**
 * Clic sur `axis = value`. Valeur déjà épinglée : le choix est retiré, la variante affichée ne bouge pas. Sinon : si la combinaison voulue existe, elle est
 * retenue ; sinon on se cale sur l'Item publié qui respecte TOUS les choix épinglés et ressemble le plus à la sélection courante, à défaut sur le premier
 * qui porte la valeur. Le choix est alors épinglé, avec ceux d'avant qui tiennent encore.
 */
export function click(items: readonly ChoiceItem[], state: ChoiceState, axis: string, value: string): ChoiceState {
  if (!isShown(value)) return state; // « pas de valeur » n'est jamais une pastille, donc jamais un choix
  if (state.pinned[axis] === value) {
    const { [axis]: _removed, ...rest } = state.pinned;
    return { key: state.key, pinned: rest };
  }
  const current = items.find((i) => i.public_item_key === state.key);
  if (!current) return state;
  const axes = axesOf(items);
  const wanted = items.find((i) => axes.every((a) => (a === axis ? value : valueOf(current, a)) === valueOf(i, a)));
  let next = wanted;
  if (!next) {
    const carrying = items.filter((i) => valueOf(i, axis) === value);
    const keeping = Object.keys(state.pinned).length > 0 ? carrying.filter((i) => respects(i, state.pinned, axis)) : [];
    const closeness = (i: ChoiceItem) => axes.filter((a) => a !== axis && isShown(valueOf(i, a)) && valueOf(i, a) === valueOf(current, a)).length;
    next = keeping.reduce<ChoiceItem | undefined>((best, i) => (best === undefined || closeness(i) > closeness(best) ? i : best), undefined) ?? carrying[0];
  }
  if (!next) return state;
  const stillHeld = Object.fromEntries(Object.entries(state.pinned).filter(([k, v]) => valueOf(next, k) === v));
  return { key: next.public_item_key, pinned: { ...stillHeld, [axis]: value } };
}

/** Les AUTRES axes que le recalage a changés : de quoi dire à l'acheteur ce qui a été ajusté. Un axe qui devient « sans valeur » n'est pas annoncé (il disparaît de la fiche) ; `from` vaut `NO_VALUE` quand l'axe n'avait pas de valeur. */
export function adjustments(items: readonly ChoiceItem[], beforeKey: string, afterKey: string, clickedAxis: string): Adjustment[] {
  const before = items.find((i) => i.public_item_key === beforeKey);
  const after = items.find((i) => i.public_item_key === afterKey);
  if (!before || !after) return [];
  return axesOf(items)
    .filter((a) => a !== clickedAxis && valueOf(before, a) !== valueOf(after, a) && isShown(valueOf(after, a)))
    .map((a) => ({ axis: a, from: valueOf(before, a), to: valueOf(after, a) }));
}
