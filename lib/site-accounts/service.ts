import { getPool } from "../site-db/pool";
import { createAccountService } from "./http";
import { accountsEnabled } from "./config";
let service: ReturnType<typeof createAccountService> | undefined;
export function accountRequest(req: Request): Promise<Response> {
  if (!accountsEnabled()) return Promise.resolve(Response.json({ message: "Introuvable." }, { status: 404, headers: { "cache-control": "no-store" } }));
  try { return (service ??= createAccountService(getPool(), process.env)).handle(req); }
  catch { console.error("[site-accounts] ACCOUNT_CONFIG_INVALID"); return Promise.resolve(Response.json({ message: "Service momentanément indisponible, réessayez dans un instant." }, { status: 503, headers: { "cache-control": "no-store" } })); }
}
