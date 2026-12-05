/**
 * Cercle C, PR 8 (contrat site_account_erasure.v1) : les deux routes que la Factory appelle. Le site n'appelle jamais la Factory.
 *   GET  /api/site/accounts/erasures      portée site_accounts.erasures_read  -> 200 le lot des ordres sans accusé (100 au plus)
 *   POST /api/site/accounts/erasures/ack  portée site_accounts.erasures_ack   -> 200 {"accepted":true} ; le même accusé renvoyé aussi
 * Même porte datée que les routes des demandes (HTTPS hors boucle locale, une clé ACTIVE de la portée, signature, horloge, nonce) et
 * réponse signée par la clé d'accusé du site : sans elle, aucun 200 ne part. Interrupteur éteint : 404, que la Factory lit « pas encore ».
 * Le journal garde un code, jamais un corps ni une référence.
 */
import type { Pool } from "pg";
import { getPool } from "../site-db/pool";
import { readBoundedBody } from "../site-publish/http";
import { signedPath } from "../site-publish/transport-gate";
import { checkRouteRequest, transportSecure } from "../site-requests-routes/gate";
import { signed } from "../site-requests-routes/http";
import { loadRouteKeyring, SCOPE_ACCOUNT_ERASURES_ACK, SCOPE_ACCOUNT_ERASURES_READ, type RouteKeyring, type RouteScope } from "../site-requests-routes/keyring";
import type { Env } from "./config";
import { erasureEnabled, pendingErasureOrders, recordErasureAck } from "./erasure";

export const MAX_ACK_BYTES = 64 * 1024;
type Deps = { pool: Pool; env: Env; now: () => Date; keyring: () => RouteKeyring; sign: (req: Request, res: Response) => Promise<Response> };
// La base n'est ouverte que si le test ne la fournit pas.
const resolve = (injected?: Partial<Deps>): Deps => ({ pool: injected?.pool ?? getPool(), env: injected?.env ?? process.env, now: injected?.now ?? (() => new Date()),
  keyring: injected?.keyring ?? loadRouteKeyring, sign: injected?.sign ?? signed });
const json = (status: number, value: unknown): Response => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function gate(req: Request, scope: RouteScope, maxBytes: number, run: (deps: Deps, body: Uint8Array) => Promise<Response>, injected?: Partial<Deps>): Promise<Response> {
  const sign = injected?.sign ?? signed;
  const refuse = async (status: number, code: string): Promise<Response> => {
    try { return await sign(req, json(status, { accepted: false, error_codes: [code] })); } catch { return json(503, { accepted: false, error_codes: ["UNAVAILABLE"] }); }
  };
  if (!transportSecure(req.url, req.headers)) return refuse(403, "HTTPS_REQUIRED");
  try {
    // L'interrupteur avant toute base ou trousseau : éteint, c'est toujours 404.
    if (!erasureEnabled(injected?.env ?? process.env)) return refuse(404, "NOT_FOUND");
    const deps = resolve(injected);
    const keyring = deps.keyring();
    if (keyring.keys.filter((k) => k["scope"] === scope && k["status"] === "ACTIVE").length !== 1) return refuse(503, "KEY_NOT_SET");
    const body = await readBoundedBody(req, maxBytes).catch(() => null);
    if (body === null) return refuse(413, "BODY_TOO_LARGE");
    const refusal = await checkRouteRequest(keyring, deps.pool, req.headers, scope, req.method, signedPath(req), body, deps.now());
    if (refusal !== null) { console.warn(`[site-accounts] effacements refusé raison=${refusal}`); return refuse(401, "SIGNATURE_INVALID"); }
    const answer = await deps.sign(req, await run(deps, body));
    // Une clé d'accusé absente ne doit jamais laisser partir une réponse 200 non signée.
    if (answer.status === 200 && (!answer.headers.has("x-c0-response-signature") || !answer.headers.has("x-c0-response-key-id"))) return json(503, { accepted: false, error_codes: ["RESPONSE_UNSIGNED"] });
    return answer;
  } catch {
    console.error("[site-accounts] effacements indisponible");
    return refuse(503, "UNAVAILABLE");
  }
}

export function erasureOrdersHttp(req: Request, injected?: Partial<Deps>): Promise<Response> {
  return gate(req, SCOPE_ACCOUNT_ERASURES_READ, 0, async (deps) => {
    if (new URL(req.url).search) return json(400, { accepted: false, error_codes: ["QUERY_REFUSED"] });
    return json(200, await pendingErasureOrders(deps.pool, deps.env));
  }, injected);
}

export function erasureAckHttp(req: Request, injected?: Partial<Deps>): Promise<Response> {
  return gate(req, SCOPE_ACCOUNT_ERASURES_ACK, MAX_ACK_BYTES, async (deps, body) => {
    let document: unknown;
    try { document = JSON.parse(Buffer.from(body).toString("utf8")); } catch { return json(400, { accepted: false, error_codes: ["ACK_MALFORMED"] }); }
    const outcome = await recordErasureAck(deps.pool, deps.env, document);
    if (outcome.status === 200) return json(200, { accepted: true });
    console.warn(`[site-accounts] accusé d'effacement refusé code=${outcome.code}`);
    return json(outcome.status, { accepted: false, error_codes: [outcome.code] });
  }, injected);
}
