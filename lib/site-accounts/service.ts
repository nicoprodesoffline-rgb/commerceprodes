import { getPool } from "../site-db/pool";
import { createAccountService } from "./http";
import { accountsEnabled } from "./config";
import { ERASURE_CLOSED, erasureEnabled } from "./erasure";
let service: ReturnType<typeof createAccountService> | undefined;
export function accountRequest(req: Request): Promise<Response> {
  // Cercle C, PR 8 : fermeture et suivi éteints répondent 404 avant toute ouverture de base.
  const erasure = /^\/api\/compte\/(effacer|effacement)$/.test(new URL(req.url).pathname);
  if (!accountsEnabled() || (erasure && !erasureEnabled())) return Promise.resolve(Response.json({ message: accountsEnabled() ? ERASURE_CLOSED : "Introuvable." }, { status: 404, headers: { "cache-control": "no-store" } }));
  try { return (service ??= createAccountService(getPool(), process.env)).handle(req); }
  catch { console.error("[site-accounts] ACCOUNT_CONFIG_INVALID"); return Promise.resolve(Response.json({ message: "Service momentanément indisponible, réessayez dans un instant." }, { status: 503, headers: { "cache-control": "no-store" } })); }
}
