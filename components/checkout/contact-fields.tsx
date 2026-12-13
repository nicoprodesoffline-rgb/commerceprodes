"use client";

/**
 * Coordonnées C0 §10.2 (organisation, contact, e-mail, téléphone facultatif) + message (devis). Contrôles côté
 * client = aide à la saisie SEULEMENT, avec les expressions du C0 vendu (`EMAIL`, `PHONE`, longueurs) : le serveur
 * revalide tout et reste l'autorité (refus `INVALID_DATA`). Erreurs : résumé + message sous le champ (DA §10).
 */
import { EMAIL, PHONE } from "@/c0/ts/src/formats";

export type Contact = {
  organisation_name: string;
  /** Seule valeur envoyée (C0 contact_name, 1–200). En commande, recomposée « Prénom Nom » à chaque frappe (décision EC du 13/12 ; aucune civilité, aucun champ ajouté au contrat). */
  contact_name: string;
  email: string;
  phone: string;
  /** Commande seulement (V5) : saisies séparées, jamais envoyées telles quelles. Absentes : le nom déjà connu (carnet du compte) s'affiche dans « Nom ». */
  first_name?: string;
  last_name?: string;
};
export const EMPTY_CONTACT: Contact = { organisation_name: "", contact_name: "", email: "", phone: "" };
export type FieldErrors = Partial<Record<keyof Contact | "message", string>>;

const BLANK = /^[\t\n\x0b\x0c\r ]*$/;
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const len = (s: string) => [...s].length;

export function validateContact(c: Contact, message: string | null, labels: { organisation?: string } = {}): FieldErrors {
  const e: FieldErrors = {};
  const text = (v: string, max: number, label: string, multiline = false): string | undefined => {
    if (BLANK.test(v)) return `${label} : champ obligatoire.`;
    if (len(v) > max) return `${label} : ${max} caractères au maximum (actuellement ${len(v)}).`;
    if (CONTROL.test(v) || (!multiline && /[\t\n\r]/.test(v))) return `${label} : caractères non admis.`;
    return undefined;
  };
  e.organisation_name = text(c.organisation_name, 200, labels.organisation ?? "Organisation");
  // Borne du serveur (lib/site-requests/fields.ts checkContact : 1 à 120), plus stricte que le C0 (200) ; en commande, sur « Prénom Nom » composé.
  e.contact_name = c.first_name !== undefined && BLANK.test(shownLastName(c)) ? "Nom : champ obligatoire."
    : c.first_name !== undefined && len(c.contact_name) > 120 ? `Prénom et nom : 120 caractères au maximum ensemble (actuellement ${len(c.contact_name)}).`
    : text(c.contact_name, 120, "Nom du contact");
  if (!EMAIL.test(c.email) || c.email.length > 254) e.email = "E-mail : saisissez une adresse valide avec un nom, le signe @ et un domaine.";
  if (c.phone.trim() !== "" && !PHONE.test(c.phone)) e.phone = "Téléphone : saisissez 6 à 20 chiffres, avec éventuellement des espaces, points ou tirets.";
  if (message !== null && message.trim() !== "") e.message = len(message) > 2000 ? `Message : 2 000 caractères au maximum (actuellement ${len(message)}).` : CONTROL.test(message) ? "Message : caractères non admis." : undefined;
  for (const k of Object.keys(e) as (keyof FieldErrors)[]) if (e[k] === undefined) delete e[k];
  return e;
}

/** « Prénom Nom » : chaque partie sans espaces de bord, Prénom facultatif (seul le nom du contact est exigé par le contrat). */
export function composeName(first: string, last: string): string {
  return [first.trim(), last.trim()].filter((p) => p !== "").join(" ");
}

/** Ce que montre « Nom » : la saisie séparée, ou, tant que Nom et Prénom sont vides, le nom du contact déjà connu (carnet du compte) : jamais un nom envoyé sans être visible. */
export function shownLastName(c: Contact): string {
  return c.last_name || c.first_name ? c.last_name ?? "" : c.contact_name;
}

/** Saisie de « Nom » ou « Prénom » en commande : le nom du contact envoyé est recomposé ; un nom déjà connu (carnet) reste dans « Nom », rien n'est perdu. */
export function withNamePart(c: Contact, part: "first_name" | "last_name", value: string): Contact {
  const first = part === "first_name" ? value : c.first_name ?? "";
  const last = part === "last_name" ? value : shownLastName(c);
  return { ...c, first_name: first, last_name: last, contact_name: composeName(first, last) };
}

/** Corps `contact` C0 : téléphone vide → `null`. Prénom et nom séparés ne partent jamais (seul contact_name). */
export function contactBody(c: Contact) {
  return { organisation_name: c.organisation_name, contact_name: c.contact_name, email: c.email.trim(), phone: c.phone.trim() === "" ? null : c.phone.trim() };
}

const FIELDS: [keyof Contact, string, string, number, string, string][] = [
  ["organisation_name", "Organisation", "text", 200, "organization", "Mairie, école, association…"],
  ["contact_name", "Nom du contact", "text", 200, "name", ""],
  ["email", "E-mail", "email", 254, "email", ""],
  ["phone", "Téléphone (facultatif)", "tel", 20, "tel", ""],
];

/**
 * `organisation` : libellé et aide du champ organisation_name selon le profil de commande (décision de Nico du 13/12 : « Nom ou organisation » pour un particulier,
 * visible et obligatoire, jamais rempli à sa place). Par défaut « Organisation ».
 */
export function ContactFields({ value, onChange, errors, showErrors, splitName = false, hideLegend = false, organisation }: { value: Contact; onChange: (c: Contact) => void; errors: FieldErrors; showErrors: boolean; splitName?: boolean; hideLegend?: boolean; organisation?: { label: string; hint: string } }) {
  return (
    <fieldset className="grid gap-4 sm:grid-cols-2">
      <legend className={hideLegend ? "sr-only" : "mb-2 text-lg font-semibold"}>Vos coordonnées</legend>
      {FIELDS.map(([f, baseLabel, type, max, auto, baseHint]) => {
        const label = f === "organisation_name" && organisation ? organisation.label : baseLabel;
        const hint = f === "organisation_name" && organisation ? organisation.hint : baseHint;
        const err = showErrors ? errors[f] : undefined;
        if (f === "contact_name" && splitName) {
          // Commande (V5) : « Nom » porte l'identifiant et l'erreur du nom du contact ; « Prénom » est facultatif.
          const last = shownLastName(value);
          return (
            <div key={f} className="contents">
              <div>
                <label htmlFor="f-contact_name" className="block text-sm font-medium">Nom<span aria-hidden="true"> *</span></label>
                <input id="f-contact_name" name="last_name" type="text" autoComplete="family-name" required value={last}
                  aria-invalid={err ? true : undefined} aria-describedby={err ? "f-contact_name-err" : undefined}
                  onChange={(e) => onChange(withNamePart(value, "last_name", e.target.value))}
                  className={`mt-1 block h-[44px] w-full rounded-[9px] border bg-white px-3 ${err ? "border-signal" : "border-line-strong"}`} />
                {err && <p id="f-contact_name-err" className="mt-1 text-sm text-signal">{err}</p>}
              </div>
              <div>
                <label htmlFor="f-first_name" className="block text-sm font-medium">Prénom <span className="font-normal text-ink-3">(facultatif)</span></label>
                <input id="f-first_name" name="first_name" type="text" autoComplete="given-name" value={value.first_name ?? ""}
                  onChange={(e) => onChange(withNamePart(value, "first_name", e.target.value))}
                  className="mt-1 block h-[44px] w-full rounded-[9px] border border-line-strong bg-white px-3" />
              </div>
            </div>
          );
        }
        return (
          <div key={f}>
            <label htmlFor={`f-${f}`} className="block text-sm font-medium">
              {label}
              {f !== "phone" && <span aria-hidden="true"> *</span>}
            </label>
            {hint && <p id={`f-${f}-hint`} className="text-xs text-ink-3">{hint}</p>}
            <input
              id={`f-${f}`}
              name={f}
              type={type}
              autoComplete={auto}
              maxLength={f === "contact_name" ? undefined : max}
              required={f !== "phone"}
              value={value[f]}
              aria-invalid={err ? true : undefined}
              aria-describedby={[hint ? `f-${f}-hint` : "", err ? `f-${f}-err` : ""].filter(Boolean).join(" ") || undefined}
              onChange={(e) => onChange({ ...value, [f]: e.target.value })}
              className={`mt-1 block h-[44px] w-full rounded-[9px] border bg-white px-3 ${err ? "border-signal" : "border-line-strong"}`}
            />
            {err && <p id={`f-${f}-err`} className="mt-1 text-sm text-signal">{err}</p>}
          </div>
        );
      })}
      <p className="text-xs text-ink-3 sm:col-span-2"><span aria-hidden="true">* </span>Champ obligatoire.</p>
    </fieldset>
  );
}

export function ErrorSummary({ errors, id }: { errors: Partial<Record<string, string>>; id: string }) {
  const list = Object.entries(errors).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  if (list.length === 0) return null;
  return (
    <div id={id} tabIndex={-1} role="alert" className="rounded-[14px] border-2 border-signal bg-white p-4" data-testid="error-summary">
      <p className="font-semibold">Corrigez {list.length === 1 ? "le champ suivant" : `les ${list.length} champs suivants`} :</p>
      <ul className="mt-1 list-disc pl-5 text-sm">
        {list.map(([k, msg]) => (
          <li key={k}><a href={`#f-${k}`} className="inline-flex min-h-[44px] items-center underline">{msg}</a></li>
        ))}
      </ul>
    </div>
  );
}
