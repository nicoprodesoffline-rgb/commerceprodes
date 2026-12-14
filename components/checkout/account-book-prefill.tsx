"use client";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { EMPTY_ADDRESS, type AddressDraft } from "@/components/checkout/address-fields";
import type { Contact } from "@/components/checkout/contact-fields";
import { addressLine, type AccountBookData } from "@/components/account/account-book";
import { prefill, toDraft } from "@/lib/site-accounts/prefill";

type Setters = {
  setContact: Dispatch<SetStateAction<Contact>>;
  setDelivery: Dispatch<SetStateAction<AddressDraft>>;
  setBilling: Dispatch<SetStateAction<AddressDraft>>;
  setBillingOther: Dispatch<SetStateAction<boolean>>;
};
const draft = toDraft;

/**
 * Cercle C, PR 4 : avec le carnet ouvert et une session, préremplit une fois les champs encore vides (nom, e-mail,
 * téléphone ; adresses de la commande). Ce qui part est ce que le client voit et corrige dans le formulaire : la demande
 * garde sa propre copie, et rien de ce formulaire ne revient dans le carnet. Sans carnet ou sans session : rien ne change.
 */
export function useAccountBook(enabled: boolean, mode: "quote" | "order", current: { contact: Contact; delivery: AddressDraft; billing: AddressDraft; billingOther: boolean }, s: Setters): AccountBookData | null {
  const [book, setBook] = useState<AccountBookData | null>(null);
  const [applied, setApplied] = useState(false);
  const { setContact, setDelivery, setBilling, setBillingOther } = s;
  // Une seule fois, dès que le carnet arrive, sur les valeurs du moment : ce que le client a déjà tapé reste.
  useEffect(() => {
    if (!book || applied) return;
    setApplied(true);
    const next = prefill(book, mode, current);
    setContact(next.contact); setDelivery(next.delivery); setBilling(next.billing); setBillingOther(next.billingOther);
  }, [book, applied, mode, current, setContact, setDelivery, setBilling, setBillingOther]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch("/api/compte/carnet", { cache: "no-store" }).then(async (r) => {
      // Corps lu même en erreur : laissé en plan, le navigateur garde la requête ouverte (escape.ui du 14/12).
      if (!r.ok || !live) { void r.arrayBuffer().catch(() => undefined); return; }
      const data: AccountBookData | null = (await r.json()).book ?? null;
      if (!data || !live) return;
      setBook(data);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [enabled]);
  return book;
}

/** Choix d'une adresse du carnet ; elle remplit les champs, qui restent modifiables pour cette demande seulement. */
export function BookPicker({ book, onDelivery, onBilling }: { book: AccountBookData; onDelivery: (a: AddressDraft) => void; onBilling: (a: AddressDraft) => void }) {
  if (book.delivery.length === 0 && !book.billing) return null;
  return <div className="space-y-3 rounded-[9px] bg-surface p-4" data-testid="book-picker">
    {book.delivery.length > 0 && <label className="block" htmlFor="book-delivery-choice">
      <span className="text-sm font-medium">Livrer à une adresse de mon carnet</span>
      <select id="book-delivery-choice" className="mt-1 block min-h-12 w-full rounded-[9px] border border-line-strong bg-white px-3" defaultValue={book.delivery[0]?.id}
        onChange={(e) => { const a = book.delivery.find((x) => x.id === e.target.value); onDelivery(a ? draft(a) : EMPTY_ADDRESS); }}>
        {book.delivery.map((a) => <option key={a.id} value={a.id}>{addressLine(a)}</option>)}
        <option value="">Une autre adresse</option>
      </select>
    </label>}
    {book.billing && <p className="text-sm">Facturation : {addressLine(book.billing)}. <button type="button" className="inline-flex min-h-11 items-center underline" onClick={() => onBilling(draft(book.billing!))}>Reprendre cette adresse</button></p>}
    <p className="text-sm text-ink-2">Les adresses choisies se modifient ci-dessous pour cette demande seulement ; votre carnet ne change pas.</p>
  </div>;
}
