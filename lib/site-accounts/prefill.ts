/**
 * Cercle C, PR 4 : ce que le carnet préremplit dans un formulaire de devis ou de commande. Fonction pure : elle ne remplit
 * que les champs encore vides (une saisie du client n'est jamais écrasée) ; les adresses seulement pour une commande.
 */
export type DraftAddress = { name: string; line1: string; line2: string; postal_code: string; city: string };
export type DraftContact = { organisation_name: string; contact_name: string; email: string; phone: string };
type BookAddress = { name: string; line1: string; line2: string | null; postal_code: string; city: string };
export type PrefillBook = { profile: { name: string; email: string; phone: string }; delivery: BookAddress[]; billing: BookAddress | null };
export type Draft = { contact: DraftContact; delivery: DraftAddress; billing: DraftAddress; billingOther: boolean };

export const toDraft = (a: BookAddress): DraftAddress => ({ name: a.name, line1: a.line1, line2: a.line2 ?? "", postal_code: a.postal_code, city: a.city });
const blank = (a: DraftAddress): boolean => Object.values(a).every((v) => v === "");

export function prefill(book: PrefillBook, mode: "quote" | "order", draft: Draft): Draft {
  const p = book.profile;
  const contact = { ...draft.contact, contact_name: draft.contact.contact_name || p.name, email: draft.contact.email || p.email, phone: draft.contact.phone || p.phone };
  if (mode !== "order") return { ...draft, contact };
  const first = book.delivery[0];
  const delivery = first && blank(draft.delivery) ? toDraft(first) : draft.delivery;
  const takeBilling = !!book.billing && blank(draft.billing);
  return { contact, delivery, billing: takeBilling ? toDraft(book.billing!) : draft.billing, billingOther: draft.billingOther || takeBilling };
}
