import type { Env } from "./config";
const logged = Symbol.for("prodes.accounts.turnstile.off");
const partialLogged = Symbol.for("prodes.accounts.turnstile.partial");
type Holder = typeof globalThis & { [logged]?: boolean; [partialLogged]?: boolean };
export type TurnstileAction = "signup" | "reset" | "quote" | "contact";
/** Clé publique à donner à la page : seulement quand les deux clés sont posées (sinon aucun faux défi). */
export function turnstileSiteKey(env: Env): string {
  return env.SITE_TURNSTILE_SITE_KEY && env.SITE_TURNSTILE_SECRET_KEY ? env.SITE_TURNSTILE_SITE_KEY : "";
}
/** Aucune dépendance client ; seules les réponses vérifiées du service officiel sont admises. */
export async function checkTurnstile(env: Env, token: string, action: TurnstileAction, request: typeof fetch = fetch, log: (s: string) => void = console.info): Promise<boolean> {
  if (!env.SITE_TURNSTILE_SECRET_KEY && !env.SITE_TURNSTILE_SITE_KEY) {
    if (!(globalThis as Holder)[logged]) { log("[site-accounts] Turnstile éteint : limites et champ piège actifs."); (globalThis as Holder)[logged] = true; }
    return true;
  }
  if (!env.SITE_TURNSTILE_SECRET_KEY || !env.SITE_TURNSTILE_SITE_KEY) {
    if (!(globalThis as Holder)[partialLogged]) { log("Turnstile : une seule des deux clés est posée ; création de compte, accès perdu, devis et contact refusés jusqu'à ce que les deux soient posées"); (globalThis as Holder)[partialLogged] = true; }
    return false;
  }
  if (!token || token.length > 2048) return false;
  try {
    const response = await request("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: new URLSearchParams({ secret: env.SITE_TURNSTILE_SECRET_KEY, response: token }), signal: AbortSignal.timeout(5000) });
    if (!response.ok) return false;
    const result = await response.json();
    return result.success === true && result.hostname === new URL(env.SITE_PUBLIC_ORIGIN!).hostname && result.action === action;
  } catch { return false; }
}
