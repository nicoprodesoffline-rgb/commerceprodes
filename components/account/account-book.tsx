"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AddressFields, EMPTY_ADDRESS, type AddressDraft } from "@/components/checkout/address-fields";

type Address = { id: string; kind: "delivery" | "billing"; name: string; line1: string; line2: string | null; postal_code: string; city: string };
type Profile = { name: string; email: string; phone: string; customerType: string };
export type AccountBookData = { profile: Profile; delivery: Address[]; billing: Address | null };
const INPUT = "mt-1 block min-h-12 w-full rounded-[9px] border border-line-strong bg-white px-3";
const BUTTON = "inline-flex min-h-12 items-center justify-center rounded-[9px] bg-brand px-5 font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY = "inline-flex min-h-11 items-center justify-center rounded-[9px] border border-line-strong bg-white px-4 font-medium hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60";
export const CUSTOMER_TYPE_LABELS: Record<string, string> = { collectivite: "Collectivité", particulier: "Particulier", entreprise: "Entreprise", autres: "Autres" };
const OFF = "Le carnet du compte est indisponible pour l’instant. Vos coordonnées et adresses se saisissent à chaque demande.";
const draft = (a: Address): AddressDraft => ({ name: a.name, line1: a.line1, line2: a.line2 ?? "", postal_code: a.postal_code, city: a.city });
export const addressLine = (a: Address): string => [a.name, a.line1, a.line2, `${a.postal_code} ${a.city}`].filter(Boolean).join(", ");
const complete = (a: AddressDraft): boolean => !!(a.name.trim() && a.line1.trim() && a.postal_code.trim() && a.city.trim());

/** Cercle C, PR 4 : coordonnées (nom, téléphone, catégorie) et carnet d'adresses du compte. */
export function AccountBook({ enabled }: { enabled: boolean }) {
  const [book, setBook] = useState<AccountBookData | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string | null; kind: "delivery" | "billing"; value: AddressDraft } | null>(null);
  const [tried, setTried] = useState(false);
  // Où afficher le dernier message : près du formulaire ou de l'adresse concernés (lisible sans défiler à 390 px).
  const [at, setAt] = useState<string>("");
  const [removing, setRemoving] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    fetch("/api/compte/carnet", { cache: "no-store" }).then(async (r) => {
      if (r.status === 401) { setSignedOut(true); return; }
      if (!r.ok) throw Error();
      setBook((await r.json()).book);
    }).catch(() => setError("Impossible de charger votre carnet. Réessayez dans un instant."));
  }, [enabled]);
  async function send(path: string, body: Record<string, unknown>, done: string, where: string): Promise<boolean> {
    setBusy(true); setMessage(""); setError(""); setAt(where);
    try {
      const r = await fetch(`/api/compte/carnet/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await r.json().catch(() => ({}));
      if (r.status === 401) { setSignedOut(true); return false; }
      if (!r.ok) { setError(typeof data.message === "string" ? data.message : "L’enregistrement a échoué. Réessayez."); return false; }
      setBook(data.book); setMessage(done); return true;
    } catch { setError("L’enregistrement a échoué. Réessayez."); return false; } finally { setBusy(false); }
  }
  if (!enabled) return <section className="mx-auto max-w-2xl" data-testid="account-book-off"><h1 className="text-3xl">Mes coordonnées et adresses</h1><p className="mt-4 text-ink-2">{OFF}</p></section>;
  if (signedOut) return <section className="mx-auto max-w-2xl"><h1 className="text-3xl">Mes coordonnées et adresses</h1><p className="mt-4">Connectez-vous pour retrouver votre carnet.</p><Link href="/compte/connexion" className="mt-4 inline-flex min-h-11 items-center underline">Se connecter</Link></section>;
  if (!book) return error ? <p role="alert" className="text-signal">{error}</p> : <p role="status">Chargement de votre carnet…</p>;
  const { profile } = book;
  const saveAddress = async () => {
    if (!editing) return;
    setTried(true);
    if (!complete(editing.value)) { setMessage(""); setAt("address"); setError("Complétez le nom, l’adresse, le code postal et la ville."); return; }
    const ok = editing.id
      ? await send(`adresses/${editing.id}`, { ...editing.value }, "Adresse modifiée. Les demandes déjà envoyées gardent l’adresse d’origine.", "address")
      : await send("adresses", { ...editing.value, kind: editing.kind }, "Adresse ajoutée.", "address");
    if (ok) { const kind = editing.kind; setEditing(null); setTried(false); setAt(`list-${kind}`); }
  };
  const notice = (where: string) => at === where && (message || error)
    ? <div className="basis-full">{message && <p role="status" className="rounded-[9px] bg-surface p-3">{message}</p>}{error && <p role="alert" className="text-signal">{error}</p>}</div> : null;
  const addressCard = (a: Address) => <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid="book-address">
    <span className="break-words">{addressLine(a)}</span>
    {removing === a.id
      ? <span className="flex basis-full flex-wrap items-center gap-3 rounded-[9px] bg-surface p-3" role="group" aria-label={`Confirmer le retrait de l’adresse ${a.name}`}>
          <span>Retirer cette adresse du carnet ? Les demandes déjà envoyées la gardent.</span>
          <button type="button" className={SECONDARY} disabled={busy} onClick={async () => { if (await send(`adresses/${a.id}/supprimer`, {}, "Adresse retirée du carnet. Les demandes déjà envoyées la gardent.", `list-${a.kind}`)) setRemoving(null); }}>Oui, retirer</button>
          <button type="button" className={SECONDARY} disabled={busy} onClick={() => setRemoving(null)}>Annuler</button>
        </span>
      : <span className="flex gap-2">
          <button type="button" className={SECONDARY} disabled={busy} onClick={() => { setEditing({ id: a.id, kind: a.kind, value: draft(a) }); setTried(false); setRemoving(null); }} aria-label={`Modifier l’adresse ${a.name}`}>Modifier</button>
          <button type="button" className={SECONDARY} disabled={busy} onClick={() => { setRemoving(a.id); setAt(""); }} aria-label={`Retirer l’adresse ${a.name}`}>Retirer</button>
        </span>}
    {removing === a.id && notice(`list-${a.kind}`)}
  </li>;
  return <section className="mx-auto max-w-3xl space-y-8" data-testid="account-book">
    <div><Link href="/compte" className="inline-flex min-h-11 items-center underline">Votre compte</Link>
      <h1 className="mt-2 text-3xl">Mes coordonnées et adresses</h1>
      <p className="mt-2 text-ink-2">Elles préremplissent vos demandes de devis et vos commandes. Vous pouvez toujours les changer avant l’envoi.</p></div>
    <form className="space-y-4" data-testid="book-profile" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); await send("profil", { name: f.get("name"), phone: f.get("phone"), customerType: f.get("customerType") }, "Coordonnées enregistrées.", "profile"); }}>
      <h2 className="text-xl font-semibold">Coordonnées</h2>
      <p className="text-ink-2">E-mail du compte : <span className="break-all">{profile.email}</span></p>
      <label className="block" htmlFor="book-name"><span className="text-sm font-medium">Nom</span><input id="book-name" name="name" className={INPUT} autoComplete="name" maxLength={120} required defaultValue={profile.name} /></label>
      <label className="block" htmlFor="book-phone"><span className="text-sm font-medium">Téléphone</span><input id="book-phone" name="phone" type="tel" className={INPUT} autoComplete="tel" maxLength={30} required defaultValue={profile.phone} /></label>
      <label className="block" htmlFor="book-customerType"><span className="text-sm font-medium">Vous êtes</span><select id="book-customerType" name="customerType" className={INPUT} required defaultValue={profile.customerType}>{Object.entries(CUSTOMER_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <button className={BUTTON} disabled={busy}>Enregistrer mes coordonnées</button>
      {notice("profile")}
    </form>
    <div data-testid="account-delivery">
      <h2 className="text-xl font-semibold">Adresses de livraison</h2>
      <p className="mt-1 text-ink-2">Vous choisissez l’une d’elles à chaque demande ; 20 au plus.</p>
      {book.delivery.length === 0 ? <p className="mt-3">Aucune adresse de livraison enregistrée.</p> : <ul className="mt-3 divide-y divide-line border-y border-line">{book.delivery.map(addressCard)}</ul>}
      {!removing && notice("list-delivery")}
      {!editing && book.delivery.length < 20 && <button type="button" className={`${SECONDARY} mt-3`} disabled={busy} onClick={() => { setEditing({ id: null, kind: "delivery", value: EMPTY_ADDRESS }); setTried(false); }}>Ajouter une adresse de livraison</button>}
    </div>
    <div data-testid="account-billing">
      <h2 className="text-xl font-semibold">Adresse de facturation</h2>
      <p className="mt-1 text-ink-2">Une seule ; sans elle, la facture suit l’adresse de livraison choisie.</p>
      {book.billing ? <ul className="mt-3 divide-y divide-line border-y border-line">{addressCard(book.billing)}</ul> : <p className="mt-3">Aucune adresse de facturation enregistrée.</p>}
      {!removing && notice("list-billing")}
      {!editing && !book.billing && <button type="button" className={`${SECONDARY} mt-3`} disabled={busy} onClick={() => { setEditing({ id: null, kind: "billing", value: EMPTY_ADDRESS }); setTried(false); }}>Ajouter l’adresse de facturation</button>}
    </div>
    {editing && <form noValidate className="space-y-4 rounded-[9px] border border-line p-4" data-testid="account-address-form" onSubmit={(e) => { e.preventDefault(); void saveAddress(); }}>
      <AddressFields prefix={`book-${editing.kind}`} legend={editing.id ? "Modifier l’adresse" : editing.kind === "billing" ? "Nouvelle adresse de facturation" : "Nouvelle adresse de livraison"}
        value={editing.value} onChange={(value) => setEditing({ ...editing, value })} error={tried && !complete(editing.value) ? "Complétez le nom, l’adresse, le code postal et la ville." : undefined} showError={tried} />
      <div className="flex flex-wrap gap-3"><button className={BUTTON} disabled={busy}>Enregistrer l’adresse</button><button type="button" className={SECONDARY} onClick={() => { setEditing(null); setTried(false); setError(""); setAt(""); }}>Annuler</button></div>
      {notice("address")}
    </form>}
  </section>;
}
