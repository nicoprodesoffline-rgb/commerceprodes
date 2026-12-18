"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { disableAccountCart, forgetAccountCart, noteLogin, SESSION_EVENT } from "@/lib/site-accounts/cart-sync";

/**
 * Cercle C, PR 8 : fermer son compte, puis suivre l'effacement par un lien privé. Le compte disparaît au clic : l'état ne se lit plus
 * par une session, seulement par ce lien, donné une fois et à garder.
 */
const INPUT = "mt-1 block min-h-12 w-full rounded-[9px] border border-line-strong bg-white px-3";
const DANGER = "inline-flex min-h-12 items-center justify-center rounded-[9px] bg-signal px-5 font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY = "inline-flex min-h-11 items-center justify-center rounded-[9px] border border-line-strong bg-white px-4 font-medium hover:bg-surface";

async function post(action: string, body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const r = await fetch(`/api/compte/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    return { ok: r.ok, data: await r.json() };
  } catch { return { ok: false, data: { message: "Connexion interrompue. Réessayez dans un instant." } }; }
}

export function AccountErasureForm({ twoFactor }: { twoFactor: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [backup, setBackup] = useState(false);
  const result = useRef<HTMLParagraphElement>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setMessage("");
    // Comme à la déconnexion : le panier du compte s'arrête avant l'envoi ; le brouillon qui lui appartenait est oublié ensuite.
    try { disableAccountCart(window.localStorage); } catch { /* stockage indisponible */ }
    window.dispatchEvent(new Event(SESSION_EVENT));
    const r = await post("effacer", { password: data.password, ...(twoFactor ? { code: data.code, backup } : {}) });
    if (r.ok && typeof r.data.suivi === "string") { try { forgetAccountCart(window.localStorage); } catch { /* stockage indisponible */ } window.location.assign(r.data.suivi); return; }
    // Refus (revue c3) : la session reste ouverte, le panier du compte reprend comme après une connexion.
    try { noteLogin(window.localStorage); } catch { /* stockage indisponible */ }
    window.dispatchEvent(new Event(SESSION_EVENT));
    setBusy(false); setMessage(typeof r.data.message === "string" ? r.data.message : "Réessayez dans un instant.");
  }
  // Revue c3 : le refus reçoit le focus une fois affiché.
  useEffect(() => { if (message) result.current?.focus(); }, [message]);
  return <section className="mt-10 border-t border-line pt-6" aria-labelledby="account-erase-title" data-testid="account-erasure">
    <h2 id="account-erase-title" className="text-xl">Fermer mon compte</h2>
    <p className="mt-2 text-ink-2">Votre compte est supprimé tout de suite, et ses connexions sont fermées sur tous vos appareils. Vos coordonnées sont effacées de vos demandes, sur le site puis chez PRODES. Les numéros et montants de vos demandes restent chez PRODES. <strong className="text-ink">Ce geste ne s’annule pas.</strong></p>
    <form className="mt-5 space-y-4" onSubmit={submit}>
      <label className="block" htmlFor="account-erase-password"><span className="text-sm font-medium">Votre mot de passe actuel</span>
        <input className={INPUT} id="account-erase-password" name="password" type="password" autoComplete="current-password" maxLength={128} required /></label>
      {twoFactor && <>
        <label className="block" htmlFor="account-erase-code"><span className="text-sm font-medium">{backup ? "Code de secours" : "Code de votre application"}</span>
          <input className={INPUT} id="account-erase-code" name="code" type="text" autoComplete="one-time-code" maxLength={64} required /></label>
        <button type="button" className="min-h-11 underline" onClick={() => setBackup(v => !v)}>{backup ? "Utiliser mon application" : "J’ai perdu mon téléphone : utiliser un code de secours"}</button>
      </>}
      <label className="flex min-h-11 items-center gap-3" htmlFor="account-erase-sure"><input id="account-erase-sure" name="sure" type="checkbox" className="h-5 w-5" required /><span>Je veux effacer mon compte définitivement</span></label>
      <button className={DANGER} disabled={busy}>{busy ? "Patientez…" : "Effacer mon compte"}</button>
    </form>
    {message && <p ref={result} tabIndex={-1} role="alert" className="mt-5 rounded-[9px] bg-surface p-4 text-signal">{message}</p>}
  </section>;
}

type State = { state: "en_cours" | "effectue"; requested_at: string };
const date = (iso: string): string => new Date(iso).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });

export function AccountErasureStatus() {
  const [state, setState] = useState<State | null>(null);
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    // Compte sans aucune demande : effacé d'un coup, sans lien de suivi ni date gardée.
    if (hash.has("effectue")) { setState({ state: "effectue", requested_at: "" }); return; }
    const token = hash.get("suivi") ?? "";
    setLink(window.location.href);
    if (!token) { setMessage("Ouvrez le lien de suivi complet qui vous a été donné à l’effacement du compte."); return; }
    post("effacement", { suivi: token }).then(r => { if (r.ok) setState(r.data as State); else setMessage(typeof r.data.message === "string" ? r.data.message : "Réessayez dans un instant."); });
  }, []);
  if (message) return <section className="mx-auto max-w-2xl"><h1 className="text-3xl">Suivi de l’effacement</h1><p role="alert" className="mt-5 rounded-[9px] bg-surface p-4 text-signal">{message}</p></section>;
  if (!state) return <p role="status">Chargement du suivi…</p>;
  const done = state.state === "effectue";
  return <section className="mx-auto max-w-2xl" data-testid="account-erasure-status">
    <h1 className="text-3xl">{done ? "Effacement effectué" : "Effacement en cours"}</h1>
    <p className="mt-4">{done && !state.requested_at ? "Votre compte est supprimé." : done
      ? "Votre compte est supprimé, et vos coordonnées sont effacées de vos demandes, sur le site et chez PRODES. Les numéros et montants de vos demandes restent chez PRODES."
      : "Votre compte est supprimé du site, et vos coordonnées sont effacées de vos demandes sur le site. PRODES les efface maintenant dans ses propres dossiers ; revenez sur ce lien pour voir la fin."}</p>
    {state.requested_at && <p className="mt-3 text-ink-2">Demande faite le {date(state.requested_at)}.</p>}
    {!done && <div className="mt-6 rounded-[9px] bg-surface p-4">
      <p className="font-semibold">Gardez ce lien : c’est le seul moyen de suivre l’effacement.</p>
      <p className="mt-2 break-all font-mono text-sm">{link}</p>
      <button type="button" className={`${SECONDARY} mt-3`} onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied("Lien copié."); } catch { setCopied("Copie impossible : sélectionnez le lien."); } }}>Copier le lien</button>
      {copied && <p role="status" className="mt-2 text-sm text-ink-2">{copied}</p>}
    </div>}
    <Link href="/" className="mt-6 inline-flex min-h-11 items-center underline">Revenir à l’accueil</Link>
  </section>;
}
