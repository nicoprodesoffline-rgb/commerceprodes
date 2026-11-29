import type { Pool } from "pg";
import { setTimeout as delay } from "node:timers/promises";
import { accountsEnabled, accountConfig, registration, validEmail, type Env } from "./config";
import { createAccountAuth, type AccountAuth } from "./auth";
import { accountMail, tokenHash } from "./mail";
import { refreshAccountTexts } from "./texts";
import { checkTurnstile } from "./turnstile";
import { accountRequestsEnabled, linkRequests, listRequests, readDocument, readRequest } from "./requests";
import { ERASURE_CLOSED, eraseAccount, erasureEnabled, erasureState } from "./erasure";
import { accountLimit } from "../site-ratelimit/accounts";
import { CART_BODY_LIMIT, accountCartEnabled, ownerToken, parseCartBody, readCart, saveCart } from "./cart";
import { ackMailMode, privateAckDirectory } from "../site-ack-mail/config";
import { renderSVG } from "uqr";
const GENERIC = "Si cette adresse permet ce geste, un message de compte est préparé. Consultez votre messagerie.";
// Revue d'interface c3 (#35) : même réponse que l'adresse soit connue ou non, mais avec les mots du client.
const REGISTERED = "Si cette adresse peut ouvrir un compte, nous venons de vous écrire. Ouvrez le message pour confirmer votre adresse.";
/** QR code de l'adresse otpauth, fabriqué ici (jamais par un service tiers), servi en image data: déjà admise par la CSP. */
const totpQr = (uri: string): string => `data:image/svg+xml;base64,${Buffer.from(renderSVG(uri, { border: 2 })).toString("base64")}`;
const BAD_LOGIN = "Connexion refusée. Vérifiez vos informations ou retrouvez votre accès.";
const TEMPORARY = "Service momentanément indisponible, réessayez dans un instant.";
// Cercle C, PR 8 : la fermeture du compte exige le mot de passe, et le code quand la deuxième preuve est active.
const REAUTH = "Mot de passe ou code refusé : votre compte n’est pas effacé.";
const REAUTH_CODE = "Saisissez aussi le code de votre application, ou un code de secours.";
const UNKNOWN_LINK = "Ce lien de suivi est inconnu. Vérifiez l’adresse complète du lien.";
const POSTS = new Set(["effacer", "effacement", "register", "login", "logout", "request-reset", "resend-confirm", "confirm", "reset", "two-factor/enable", "two-factor/disable", "two-factor/verify-totp", "two-factor/verify-backup-code", "two-factor/generate-backup-codes"]);
const PADDED = new Set(["register", "login", "request-reset", "resend-confirm"]);
const response = (body: unknown, status = 200): Response => Response.json(body, { status, headers: { "cache-control": "no-store", "pragma": "no-cache" } });
const refusal = (message: string, status: number): Response => response({ message }, status);
function cookies(source: Response, target: Response): Response {
  for (const value of source.headers.getSetCookie()) target.headers.append("set-cookie", value);
  return target;
}
async function readBody(req: Request, limit = 16384): Promise<Record<string, unknown>> {
  if (Number(req.headers.get("content-length")) > limit) throw new Error("BODY_TOO_LARGE");
  const reader = req.body?.getReader();
  if (!reader) throw new Error("BODY_INVALID");
  let bytes = 0; const chunks: Uint8Array[] = [];
  try {
    for (;;) { const { done, value } = await reader.read(); if (done) break; bytes += value.length; if (bytes > limit) { await reader.cancel(); throw new Error("BODY_TOO_LARGE"); } chunks.push(value); }
  } finally { reader.releaseLock(); }
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("BODY_INVALID");
  return body;
}
export function createAccountService(pool: Pool, env: Env, challenge: typeof checkTurnstile = checkTurnstile) {
  let auth: AccountAuth | undefined;
  const getAuth = () => (auth ??= createAccountAuth(pool, env));
  async function invoke(path: string, req: Request, body?: Record<string, unknown>): Promise<Response> {
    const headers = new Headers({ origin: accountConfig(env).origin, "content-type": "application/json" });
    const cookie = req.headers.get("cookie"); if (cookie) headers.set("cookie", cookie);
    return getAuth().handler(new Request(`${accountConfig(env).origin}/api/compte/interne/${path}`, { method: body ? "POST" : "GET", headers, ...(body ? { body: JSON.stringify(body) } : {}) }));
  }
  /** Source unique des accès authentifiés, sans cache cookie ; échéances absolue et d'inactivité. */
  async function session(req: Request) {
    const result = await invoke("get-session", req);
    const data = await result.json();
    if (!result.ok || !data?.session || !data?.user?.emailVerified) return { result, data: null };
    const touched = await pool.query('UPDATE site_account_session SET "lastSeenAt"=now() WHERE id=$1 AND "expiresAt">now() AND "createdAt">now()-interval \'7 days\' AND "lastSeenAt">now()-interval \'1 day\' RETURNING id', [data.session.id]);
    if (!touched.rowCount) { await pool.query('DELETE FROM site_account_session WHERE id=$1', [data.session.id]); return { result, data: null }; }
    return { result, data };
  }
  /** Les cookies du compte, rendus caducs avec la session supprimée (les noms de BetterAuth avec le préfixe du site). */
  function expireCookies(target: Response): Response {
    const secure = accountConfig(env).secure;
    for (const name of ["session_token", "two_factor", "dont_remember"]) {
      for (const full of [`prodes-account.${name}`, ...(secure ? [`__Secure-prodes-account.${name}`] : [])]) {
        target.headers.append("set-cookie", `${full}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`);
      }
    }
    return target;
  }
  /** Fermer son compte : session confirmée, mot de passe revérifié, code exigé si la deuxième preuve est active ; puis tout d'un coup. */
  async function erase(req: Request, body: Record<string, unknown>): Promise<Response> {
    if (!erasureEnabled(env)) return refusal(ERASURE_CLOSED, 404);
    const state = await session(req);
    const user = state.data?.user as { id: string; twoFactorEnabled?: boolean } | undefined;
    if (!user) return refusal(BAD_LOGIN, 401);
    if (typeof body.password !== "string" || !body.password || body.password.length > 128) return refusal(REAUTH, 401);
    const cookie = req.headers.get("cookie");
    try { await getAuth().api.verifyPassword({ body: { password: body.password }, headers: new Headers(cookie ? { cookie } : {}) }); }
    catch { return refusal(REAUTH, 401); }
    if (user.twoFactorEnabled) {
      const code = typeof body.code === "string" ? body.code.trim() : "";
      if (!code || code.length > 64) return refusal(REAUTH_CODE, 401);
      const checked = await invoke(body.backup === true ? "two-factor/verify-backup-code" : "two-factor/verify-totp", req, { code, trustDevice: false });
      if (!checked.ok) return refusal(REAUTH, 401);
    }
    const done = await eraseAccount(pool, env, user.id);
    if (!done) return refusal(BAD_LOGIN, 401);
    return expireCookies(response({ state: "en_cours", suivi: `/compte/effacement#suivi=${done.token}` }));
  }
  async function consume(req: Request, action: "confirm" | "reset", body: Record<string, unknown>) {
    if (typeof body.token !== "string" || body.token.length > 256 || body.token.length < 20) return refusal("Lien invalide ou périmé. Demandez un nouveau lien.", 400);
    if (action === "reset" && (typeof body.newPassword !== "string" || body.newPassword.length < 15 || body.newPassword.length > 128)) return refusal("Choisissez un mot de passe de 15 à 128 caractères.", 400);
    if (action === "reset") {
      // BetterAuth consomme sa preuve et révoque les sessions dans SA transaction.
      // Ne jamais garder une connexion/verrou externe en attendant une seconde connexion du même pool.
      const link = await pool.query("SELECT user_id FROM site_account_link WHERE token_hash=$1 AND purpose='reset' AND expires_at>now()", [tokenHash(body.token)]);
      if (!link.rowCount) return refusal("Lien invalide ou périmé. Demandez un nouveau lien.", 400);
      const result = await invoke("reset-password", req, { token: body.token, newPassword: body.newPassword });
      if (!result.ok) return refusal("Lien invalide ou périmé. Demandez un nouveau lien.", 400);
      await pool.query("DELETE FROM site_account_link WHERE token_hash=$1", [tokenHash(body.token)]);
      return cookies(result, response({ status: true }));
    }
    const used = await pool.query(`WITH used AS (
      DELETE FROM site_account_link WHERE token_hash=$1 AND purpose='confirm' AND expires_at>now() RETURNING user_id
    ) UPDATE site_account_user SET "emailVerified"=true,"updatedAt"=now() FROM used WHERE id=used.user_id RETURNING id`, [tokenHash(body.token)]);
    return used.rowCount ? response({ status: true }) : refusal("Lien invalide ou périmé. Demandez un nouveau lien.", 400);
  }

  /** Cercle C, PR 5 : panier du compte. Fermé (404) tant que son interrupteur est éteint ; le propriétaire est celui de la session. */
  async function cart(req: Request): Promise<Response> {
    if (!accountCartEnabled(env)) return refusal("Introuvable.", 404);
    const config = accountConfig(env);
    if (req.method === "POST") {
      if ((req.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() !== "application/json") return refusal("Format JSON requis.", 415);
      const site = req.headers.get("sec-fetch-site");
      if (req.headers.get("origin") !== config.origin || (site && site !== "same-origin" && site !== "none")) return refusal("Origine refusée.", 403);
    }
    const limited = accountLimit(req.headers, "cart", "", env);
    if (limited) return limited;
    const state = await session(req);
    const userId: unknown = state.data?.user?.id;
    if (typeof userId !== "string") return cookies(state.result, refusal("Connexion requise.", 401));
    const owner = ownerToken(userId);
    if (req.method === "GET") return response({ owner, ...(await readCart(pool, userId)) });
    let body: Record<string, unknown>;
    try { body = await readBody(req, CART_BODY_LIMIT); } catch (e) { return refusal("Panier invalide.", (e as Error).message === "BODY_TOO_LARGE" ? 413 : 400); }
    const input = parseCartBody(body);
    if (input === null) return refusal("Panier invalide.", 400);
    if (input.owner !== owner) return response({ conflict: true, owner_changed: true, owner, ...(await readCart(pool, userId)) }, 409);
    const saved = await saveCart(pool, userId, input);
    return saved.ok ? response({ owner, ...saved.cart }) : response({ owner, conflict: true, ...saved.cart }, 409);
  }

  async function execute(req: Request, action: string): Promise<Response> {
    const config = accountConfig(env);
    const mode = ackMailMode(env); // SMTP et modes inconnus : refus explicite avant toute opération.
    if (mode === "fichier") privateAckDirectory(env.SITE_ACK_MAIL_DIR);
    if (req.method === "GET") {
      const state = await session(req);
      const u = state.data?.user;
      return cookies(state.result, response({ user: u ? { name: u.name, email: u.email, phone: u.phone, customerType: u.customerType, twoFactorEnabled: !!u.twoFactorEnabled } : null }));
    }
    if ((req.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() !== "application/json") return refusal("Format JSON requis.", 415);
    const site = req.headers.get("sec-fetch-site");
    if (req.headers.get("origin") !== config.origin || (site && site !== "same-origin" && site !== "none")) return refusal("Origine refusée.", 403);
    const early = action === "logout" ? null : accountLimit(req.headers, "all", "", env);
    if (early) return early;
    let body: Record<string, unknown>;
    try { body = await readBody(req); } catch (e) { return refusal("Formulaire invalide.", (e as Error).message === "BODY_TOO_LARGE" ? 413 : 400); }
    const email = validEmail(body.email) ? body.email.toLowerCase() : "";
    // Pas de seau dépendant de l'existence du compte : toute saisie valide compte également.
    const identity = email || (typeof body.token === "string" ? tokenHash(body.token) : req.headers.get("cookie") || "");
    const limited = action === "logout" ? null : accountLimit(req.headers, action, identity, env);
    if (limited) return limited;
    if (["register", "request-reset", "resend-confirm"].includes(action)) {
      if (body.website) return response({ message: action === "register" ? REGISTERED : GENERIC }, 202);
      if (!email) return refusal("Saisissez une adresse e-mail valide.", 400);
      if (!await challenge(env, typeof body.turnstileToken === "string" ? body.turnstileToken : "", action === "request-reset" ? "reset" : "signup")) return refusal(TEMPORARY, 503);
      // Cercle C, étape 7 : les textes du compte sont lus ici, pour toute adresse, avant de savoir si le compte existe ; le message les reprend.
      await refreshAccountTexts(pool);
    }
    if (action === "confirm" || action === "reset") return consume(req, action, body);
    if (action === "effacer") return erase(req, body);
    if (action === "effacement") {
      if (!erasureEnabled(env)) return refusal(ERASURE_CLOSED, 404);
      const token = typeof body.suivi === "string" ? body.suivi : "";
      const found = token.length >= 20 && token.length <= 128 ? await erasureState(pool, token, env) : null;
      return found ? response(found) : refusal(UNKNOWN_LINK, 404);
    }
    if (action === "register") {
      const user = registration(body); if (!user) return refusal("Complétez le nom, l’e-mail, le téléphone, votre catégorie et un mot de passe de 15 à 128 caractères.", 400);
      const result = await invoke("sign-up/email", req, user);
      if (!result.ok) return refusal(TEMPORARY, 503);
      return response({ message: REGISTERED }, 202);
    }
    if (action === "request-reset" || action === "resend-confirm") {
      // En-têtes de session volontairement absents pour ne pas changer la réponse selon l'identité connectée.
      const anon = new Request(req.url);
      const result = await invoke(action === "request-reset" ? "request-password-reset" : "send-verification-email", anon, { email });
      if (!result.ok) console.error("[site-accounts] ACCOUNT_MAIL_PREPARATION_FAILED");
      return response({ message: GENERIC }, 202);
    }
    if (action === "login") {
      const result = await invoke("sign-in/email", req, { email, password: typeof body.password === "string" ? body.password : "" });
      if (!result.ok) return refusal(BAD_LOGIN, 401);
      const data = await result.json();
      if (data.user?.id && !data.twoFactorRedirect) await pool.query('UPDATE site_account_user SET "lastLoginAt"=now() WHERE id=$1', [data.user.id]);
      return cookies(result, response({ status: true, twoFactorRedirect: !!data.twoFactorRedirect }));
    }
    if (action === "logout") { const result = await invoke("sign-out", req, {}); return cookies(result, response({ status: true })); }
    const state = await session(req);
    if (["two-factor/enable", "two-factor/disable", "two-factor/generate-backup-codes"].includes(action) && !state.data) return refusal(BAD_LOGIN, 401);
    const mapped: Record<string, unknown> = action === "two-factor/enable" ? { password: body.password, method: "totp" } : action === "two-factor/disable" || action === "two-factor/generate-backup-codes" ? { password: body.password } : { code: body.code, trustDevice: false };
    const result = await invoke(action, req, mapped);
    if (!result.ok) return refusal("Code ou mot de passe refusé. Réessayez ou utilisez un code de secours.", 401);
    const data = await result.json();
    if (data.user?.id) await pool.query('UPDATE site_account_user SET "lastLoginAt"=now() WHERE id=$1', [data.user.id]);
    if (state.data && (action === "two-factor/disable" || action === "two-factor/generate-backup-codes" || (action === "two-factor/verify-totp" && !state.data.user.twoFactorEnabled))) await accountMail(pool, env, state.data.user, "two_factor_changed");
    return cookies(result, response({ status: true, ...(typeof data.totpURI === "string" ? { totpURI: data.totpURI, totpQr: totpQr(data.totpURI) } : {}), ...(data.backupCodes ? { backupCodes: data.backupCodes } : {}) }));
  }
  /** « Mes demandes » : liste, détail, PDF. Session confirmée exigée ; rattachement par l'e-mail du compte à chaque lecture. */
  async function requests(req: Request, rest: string): Promise<Response> {
    if (!accountRequestsEnabled(env)) return refusal("Introuvable.", 404);
    const state = await session(req);
    const user = state.data?.user as { id: string; email: string } | undefined;
    if (!user) return cookies(state.result, refusal("Connectez-vous pour retrouver vos demandes.", 401));
    await linkRequests(pool, user.id, user.email);
    const [ref, part] = rest.split("/");
    if (!ref) return cookies(state.result, response({ requests: await listRequests(pool, user.id) }));
    if (part === "document") {
      const doc = await readDocument(pool, user.id, ref);
      if (!doc) return refusal("Document introuvable.", 404);
      return cookies(state.result, new Response(new Uint8Array(doc.pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${doc.number}.pdf"`,
        "content-length": String(doc.pdf.length), "cache-control": "no-store", "x-content-type-options": "nosniff" } }));
    }
    const detail = await readRequest(pool, user.id, ref);
    return detail ? cookies(state.result, response({ request: detail })) : refusal("Demande introuvable.", 404);
  }
  return {
    session,
    async handle(req: Request): Promise<Response> {
      if (!accountsEnabled(env)) return refusal("Introuvable.", 404);
      const url = new URL(req.url);
      const action = url.pathname.replace(/^\/api\/compte\//, "");
      const mine = /^demandes(?:\/([A-Za-z0-9][A-Za-z0-9._:-]{0,63})(\/document)?)?$/.exec(action);
      if (mine && req.method === "GET" && !url.search) {
        try { return await requests(req, action.slice("demandes".length + 1)); }
        catch { console.error("[site-accounts] ACCOUNT_REQUESTS_FAILED"); return refusal(TEMPORARY, 503); }
      }
      if (url.search || !((req.method === "GET" && (action === "session" || action === "panier")) || (req.method === "POST" && (POSTS.has(action) || action === "panier")))) return refusal("Introuvable.", 404);
      const start = Date.now();
      try { return action === "panier" ? await cart(req) : await execute(req, action); }
      catch { console.error("[site-accounts] ACCOUNT_OPERATION_FAILED"); return refusal(TEMPORARY, 503); }
      finally { if (PADDED.has(action)) await delay(Math.max(0, 750 - (Date.now() - start))); }
    },
  };
}
