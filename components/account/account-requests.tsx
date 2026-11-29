"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

type Summary = { ref: string; kind: "quote_request" | "order"; number: string; created_at_utc: string; transmission: "recue" | "transmise"; total_ttc: string | null; document: boolean };
type Line = { label: string | null; quantity: number; unit_ht: string | null; total_ht: string | null };
type Detail = Summary & { lines: Line[]; total_ht: string | null; total_tva: string | null; delivery: string | null };
const KIND = { quote_request: "Demande de devis", order: "Commande" } as const;
const STATE = { recue: "Reçue", transmise: "Transmise à notre équipe" } as const;
const euros = (v: string | null): string => (v === null ? "—" : `${v.replace(".", ",")} €`);
const day = (utc: string): string => new Date(utc).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
const OFF = "La rubrique « Mes demandes » est indisponible pour l’instant. Le lien de suivi reçu par e-mail reste valable pour chacune de vos demandes.";

/** Cercle C, PR 3 : la liste des demandes du compte, ou le détail d'une demande (`reference`). */
export function AccountRequests({ enabled, reference }: { enabled: boolean; reference?: string }) {
  const [list, setList] = useState<Summary[] | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [message, setMessage] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    fetch(reference ? `/api/compte/demandes/${encodeURIComponent(reference)}` : "/api/compte/demandes", { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401) { setSignedOut(true); return; }
        if (r.status === 404) { setMessage("Cette demande est introuvable dans votre compte."); return; }
        if (!r.ok) throw Error();
        const data = await r.json();
        if (reference) setDetail(data.request); else setList(data.requests);
      })
      .catch(() => setMessage("Impossible de charger vos demandes. Réessayez dans un instant."));
  }, [enabled, reference]);
  if (!enabled) return <section className="mx-auto max-w-2xl" data-testid="account-requests-off"><h1 className="text-3xl">Mes demandes</h1><p className="mt-4 text-ink-2">{OFF}</p></section>;
  if (signedOut) return <section className="mx-auto max-w-2xl"><h1 className="text-3xl">Mes demandes</h1><p className="mt-4">Connectez-vous pour retrouver vos demandes.</p><Link href="/compte/connexion" className="mt-4 inline-flex min-h-11 items-center underline">Se connecter</Link></section>;
  if (message) return <section className="mx-auto max-w-2xl"><h1 className="text-3xl">Mes demandes</h1><p role="alert" className="mt-4 text-signal">{message}</p><Link href="/compte/demandes" className="mt-4 inline-flex min-h-11 items-center underline">Toutes mes demandes</Link></section>;
  if (reference) {
    if (!detail) return <p role="status">Chargement de la demande…</p>;
    return <section className="mx-auto max-w-3xl" data-testid="account-request">
      <Link href="/compte/demandes" className="inline-flex min-h-11 items-center underline">Toutes mes demandes</Link>
      <h1 className="mt-2 text-3xl">{KIND[detail.kind]} {detail.number}</h1>
      <p className="mt-2 text-ink-2">Envoyée le {day(detail.created_at_utc)} · {STATE[detail.transmission]}</p>
      <div className="mt-6 overflow-x-auto"><table className="w-full min-w-[32rem] text-left">
        <caption className="sr-only">Lignes de la demande</caption>
        <thead><tr className="border-b border-line"><th scope="col" className="py-2 pr-3">Produit</th><th scope="col" className="py-2 pr-3 text-right">Quantité</th><th scope="col" className="py-2 pr-3 text-right">Prix unitaire HT</th><th scope="col" className="py-2 text-right">Total HT</th></tr></thead>
        <tbody>{detail.lines.map((l, i) => <tr key={i} className="border-b border-line"><td className="py-2 pr-3">{l.label ?? "Produit"}</td><td className="py-2 pr-3 text-right">{l.quantity}</td><td className="py-2 pr-3 text-right">{l.unit_ht === null ? "Sur devis" : euros(l.unit_ht)}</td><td className="py-2 text-right">{l.total_ht === null ? "Sur devis" : euros(l.total_ht)}</td></tr>)}</tbody>
      </table></div>
      <dl className="ml-auto mt-6 grid max-w-sm grid-cols-2 gap-y-1" data-testid="account-request-totals">
        {detail.delivery && <><dt>Livraison</dt><dd className="text-right">{detail.delivery}</dd></>}
        <dt>Total HT</dt><dd className="text-right">{euros(detail.total_ht)}</dd>
        <dt>TVA</dt><dd className="text-right">{euros(detail.total_tva)}</dd>
        <dt className="font-semibold">Total TTC</dt><dd className="text-right font-semibold">{euros(detail.total_ttc)}</dd>
      </dl>
      {detail.document ? <a href={`/api/compte/demandes/${encodeURIComponent(detail.ref)}/document`} className="mt-6 inline-flex min-h-12 items-center justify-center rounded-[9px] bg-brand px-5 font-semibold text-white hover:bg-brand-dark">Télécharger le PDF</a>
        : <p className="mt-6 text-ink-2">Le PDF sera disponible ici dès que la demande aura été transmise à notre équipe.</p>}
    </section>;
  }
  if (!list) return <p role="status">Chargement de vos demandes…</p>;
  return <section className="mx-auto max-w-3xl" data-testid="account-requests">
    <Link href="/compte" className="inline-flex min-h-11 items-center underline">Votre compte</Link>
    <h1 className="mt-2 text-3xl">Mes demandes</h1>
    <p className="mt-2 text-ink-2">Les devis et commandes envoyés avec l’adresse e-mail de votre compte, pendant trois ans.</p>
    {list.length === 0 ? <p className="mt-6">Aucune demande pour l’instant.</p> :
      <ul className="mt-6 divide-y divide-line border-y border-line">{list.map((r) => <li key={r.ref}>
        <Link href={`/compte/demandes/${encodeURIComponent(r.ref)}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 hover:bg-surface">
          <span><span className="font-semibold">{KIND[r.kind]} {r.number}</span><span className="block text-sm text-ink-2">{day(r.created_at_utc)} · {STATE[r.transmission]}</span></span>
          <span>{r.total_ttc === null ? "Sur devis" : `${euros(r.total_ttc)} TTC`}</span>
        </Link></li>)}</ul>}
  </section>;
}
