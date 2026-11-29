"use client";
import { disableAccountCart, forgetAccountCart, noteLogin, SESSION_EVENT } from "@/lib/site-accounts/cart-sync";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Turnstile } from "./turnstile";
type User = { name: string; email: string; phone: string; customerType: string; twoFactorEnabled: boolean };
const INPUT = "mt-1 block min-h-12 w-full rounded-[9px] border border-line-strong bg-white px-3";
const BUTTON = "inline-flex min-h-12 items-center justify-center rounded-[9px] bg-brand px-5 font-semibold text-white hover:bg-brand-dark disabled:cursor-wait disabled:opacity-60";
const TITLES: Record<string, string> = { "": "Votre compte", connexion: "Se connecter", inscription: "Créer votre compte", "acces-perdu": "Retrouver votre accès", confirmation: "Confirmer votre adresse e-mail", "nouveau-mot-de-passe": "Choisir un nouveau mot de passe" };
export function AccountPanel({ page, siteKey, nonce }: { page: string; siteKey: string; nonce?: string }) {
  const [user, setUser] = useState<User | null>(null);
  const [loaded, setLoaded] = useState(page !== "");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [token, setToken] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [second, setSecond] = useState(false);
  const [backupMode, setBackupMode] = useState(false);
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const result = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (page === "confirmation" || page === "nouveau-mot-de-passe") {
      setToken(new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "");
      window.history.replaceState(null, "", window.location.pathname);
    }
    if (page === "") fetch("/api/compte/session", { cache: "no-store" }).then(async r => { if (!r.ok) throw Error(); setUser((await r.json()).user); }).catch(() => { setFailed(true); setMessage("Impossible de charger le compte. Réessayez dans un instant."); }).finally(() => setLoaded(true));
  }, [page]);
  async function send(action: string, body: Record<string, unknown>) {
    if (lock.current) return null;
    lock.current = true; setBusy(true); setMessage(""); setFailed(false);
    try {
      const r = await fetch(`/api/compte/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
      const data = await r.json();
      if (!r.ok) { setFailed(true); setMessage(data.message || "Réessayez dans un instant."); return null; }
      if (data.message) setMessage(data.message);
      return data;
    } catch { setFailed(true); setMessage("Connexion interrompue. Réessayez dans un instant."); return null; }
    finally { lock.current = false; setBusy(false); setTurnstileToken(""); setAttempt(n => n + 1); setTimeout(() => result.current?.focus(), 0); }
  }
  const field = (name: string, label: string, type = "text", autoComplete?: string, minLength?: number) => <label className="block" key={name} htmlFor={`account-${name}`}><span className="text-sm font-medium">{label}</span><input className={INPUT} id={`account-${name}`} name={name} type={type} autoComplete={autoComplete} minLength={minLength} maxLength={name === "password" || name === "newPassword" ? 128 : name === "email" ? 254 : name === "phone" ? 30 : 120} required /></label>;
  const status = message && <p ref={result} tabIndex={-1} role={failed ? "alert" : "status"} className={`mt-5 rounded-[9px] bg-surface p-4 ${failed ? "text-signal" : "text-ink-2"}`}>{message}</p>;
  const links = <nav aria-label="Accès au compte" className="mt-6 flex flex-wrap gap-x-5 gap-y-3 text-sm"><Link href="/compte/connexion" className="underline">Se connecter</Link><Link href="/compte/inscription" className="underline">Créer un compte</Link><Link href="/compte/acces-perdu" className="underline">Accès perdu</Link></nav>;
  function pauseCart() {
    try { disableAccountCart(window.localStorage); } catch { /* stockage indisponible */ }
    window.dispatchEvent(new Event(SESSION_EVENT));
  }
  async function formSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const data = Object.fromEntries(new FormData(form));
    const action = second ? backupMode ? "two-factor/verify-backup-code" : "two-factor/verify-totp" : page === "inscription" ? "register" : page === "acces-perdu" ? "request-reset" : page === "confirmation" ? "confirm" : page === "nouveau-mot-de-passe" ? "reset" : "login";
    // Invalider avant le POST : le cookie peut changer avant même que le JSON de connexion soit lu.
    if (["login", "two-factor/verify-totp", "two-factor/verify-backup-code"].includes(action)) pauseCart();
    const r = await send(action, { ...data, token, turnstileToken });
    if (!r) return;
    if (action === "login" && r.twoFactorRedirect) { setSecond(true); form.reset(); return; }
    if (["login", "two-factor/verify-totp", "two-factor/verify-backup-code"].includes(action)) { if (!r.twoFactorRedirect) { try { noteLogin(window.localStorage); } catch { /* stockage indisponible */ } } window.location.assign("/compte"); }
    else if (action === "confirm" || action === "reset") { setToken(""); setMessage(action === "confirm" ? "Votre adresse est confirmée. Vous pouvez vous connecter." : "Votre mot de passe est modifié. Reconnectez-vous sur vos appareils."); form.reset(); }
    else form.reset();
  }
  if (!loaded) return <p role="status">Chargement de votre compte…</p>;
  if (page === "" && user) return <section className="mx-auto max-w-2xl" data-testid="account-profile">
    <h1 className="text-3xl">Votre compte</h1><p className="mt-4 break-words">{user.name} · {user.email}</p>
    <button className={`${BUTTON} mt-5`} disabled={busy} onClick={async () => { pauseCart(); if (await send("logout", {})) { try { forgetAccountCart(window.localStorage); } catch { /* stockage indisponible */ } window.location.assign("/compte/connexion"); } }}>Se déconnecter</button>
    <section className="mt-10 border-t border-line pt-6"><h2 className="text-xl">Deuxième preuve de connexion</h2><p className="mt-2 text-ink-2">{user.twoFactorEnabled ? "Le code de votre application est activé." : "Facultatif : ajoutez le code d’une application d’authentification après votre mot de passe."} Gardez vos codes de secours à l’abri pour vous connecter si vous perdez votre téléphone.</p>
      <form className="mt-5 space-y-4" onSubmit={async e => { e.preventDefault(); const form=e.currentTarget; const password=new FormData(form).get("password"); const r=await send(user.twoFactorEnabled ? "two-factor/disable" : "two-factor/enable", { password }); if (r) { form.reset(); if (r.totpURI) { setSetup(r); setCodes(r.backupCodes); } else { setUser({...user,twoFactorEnabled:false}); setSetup(null); setCodes([]); setMessage("La deuxième preuve est désactivée."); } } }}>
        {field("password", "Votre mot de passe actuel", "password", "current-password")}
        <button className={BUTTON} disabled={busy}>{busy ? "Patientez…" : user.twoFactorEnabled ? "Désactiver la deuxième preuve" : "Préparer mon application"}</button>
      </form>
      {setup && <div className="mt-6 space-y-4"><p>Dans votre application, ajoutez un compte avec cette clé, puis saisissez le code affiché pour confirmer l’activation.</p><p className="break-all rounded-[9px] bg-surface p-3 font-mono" aria-label="Clé de l’application">{new URL(setup.totpURI).searchParams.get("secret")}</p><form className="space-y-4" onSubmit={async e=>{e.preventDefault();const r=await send("two-factor/verify-totp",{code:new FormData(e.currentTarget).get("code")});if(r){setUser({...user,twoFactorEnabled:true});setSetup(null);setMessage("La deuxième preuve est activée. Conservez vos codes de secours.");}}}>{field("code","Code de l’application","text","one-time-code")}<button className={BUTTON} disabled={busy}>Confirmer l’activation</button></form></div>}
      {codes.length>0 && <div className="mt-6"><h3 className="font-semibold">Codes de secours à conserver maintenant</h3><p className="mt-1 text-sm text-ink-2">Chaque code fonctionne une seule fois. Cette liste disparaît en quittant la page.</p><ul className="mt-3 grid grid-cols-1 gap-2 font-mono sm:grid-cols-2">{codes.map(code=><li key={code}>{code}</li>)}</ul></div>}
    </section>{status}
  </section>;
  const isSignup=page==="inscription", isLost=page==="acces-perdu", isConfirm=page==="confirmation", isReset=page==="nouveau-mot-de-passe";
  return <section className="mx-auto max-w-lg" data-testid="account-form"><h1 className="text-3xl">{second ? "Votre deuxième preuve" : TITLES[page]}</h1>
    <p className="mt-3 text-ink-2">{second ? "Saisissez le code de votre application ou un code de secours." : isSignup ? "Votre compte sera utilisable après confirmation de votre adresse e-mail. Vous pouvez toujours faire une demande sans compte." : isLost ? "Indiquez votre e-mail pour demander un lien à usage unique valable 15 minutes." : isConfirm ? "Validez ce geste pour confirmer votre adresse e-mail." : isReset ? "Choisissez une phrase de passe d’au moins 15 caractères. Tous vos appareils seront déconnectés." : "Connectez-vous avec votre adresse e-mail confirmée."}</p>
    <form className="mt-6 space-y-5" onSubmit={formSubmit}>
      {second ? field("code",backupMode ? "Code de secours" : "Code de l’application","text","one-time-code") : <>
        {isSignup && field("name","Nom","text","name")}
        {!isConfirm && !isReset && field("email","E-mail","email","email")}
        {!isLost && !isConfirm && field(isReset?"newPassword":"password",isReset?"Nouveau mot de passe":"Mot de passe","password",isSignup||isReset?"new-password":"current-password",isSignup||isReset?15:undefined)}
        {isSignup && <>{field("phone","Téléphone","tel","tel")}<label className="block" htmlFor="account-customerType"><span className="text-sm font-medium">Vous êtes</span><select className={INPUT} id="account-customerType" name="customerType" required defaultValue=""><option value="" disabled>Choisir</option><option value="collectivite">Collectivité</option><option value="particulier">Particulier</option><option value="entreprise">Entreprise</option><option value="autres">Autres</option></select></label><p className="text-sm text-ink-2">Utilisez une phrase de 15 à 128 caractères. Les gestionnaires de mots de passe sont acceptés.</p></>}
        {(isSignup||isLost) && <><div className="sr-only" aria-hidden="true"><label>Site web<input name="website" tabIndex={-1} autoComplete="off" /></label></div><Turnstile key={attempt} siteKey={siteKey} action={isSignup?"signup":"reset"} nonce={nonce} onToken={setTurnstileToken} /></>}
      </>}
      <button className={`${BUTTON} w-full`} disabled={busy||((isConfirm||isReset)&&!token)}>{busy ? "Patientez…" : second ? "Valider le code" : isSignup ? "Créer mon compte" : isLost ? "Demander un lien" : isConfirm ? "Confirmer mon adresse" : isReset ? "Enregistrer mon mot de passe" : "Se connecter"}</button>
      {second && <button type="button" className="min-h-11 underline" onClick={()=>setBackupMode(v=>!v)}>{backupMode?"Utiliser mon application":"J’ai perdu mon téléphone : utiliser un code de secours"}</button>}
    </form>{status}{(isConfirm||isReset)&&!token&&!message&&<p className="mt-4 text-signal" role="alert">Ouvrez le lien de votre message, ou demandez un nouveau lien.</p>}{links}
    {isConfirm && <form className="mt-8 space-y-4 border-t border-line pt-5" onSubmit={async e=>{e.preventDefault();await send("resend-confirm",{...Object.fromEntries(new FormData(e.currentTarget)),turnstileToken});}}>{field("email","E-mail pour un nouveau lien","email","email")}<Turnstile key={attempt} siteKey={siteKey} action="signup" nonce={nonce} onToken={setTurnstileToken} /><button className={BUTTON} disabled={busy}>Redemander une confirmation</button></form>}
  </section>;
}
