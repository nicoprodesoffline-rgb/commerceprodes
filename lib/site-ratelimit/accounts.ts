import { createHmac, randomBytes } from "node:crypto";
import { clientAddress, createLimiter } from "./limiter";
import type { Env } from "../site-accounts/config";
const key = Symbol.for("prodes.account.limits");
type State = { salt: Buffer; limits: Map<string, ReturnType<typeof createLimiter>> };
type Holder = typeof globalThis & { [key]?: State };
export function resetAccountLimits(): void { delete (globalThis as Holder)[key]; }
/**
 * Groupes indépendants des demandes ; état par processus comme le limiteur existant. `identity` règle le seau par compte
 * ou par adresse e-mail (5 en 10 minutes d'usine ; le carnet du compte en prend 30).
 */
export function accountLimit(headers: Headers, group: string, email: string, env: Env = process.env, now = Date.now(), identity = { limit: 5, windowMs: 600_000 }): Response | null {
  const state = ((globalThis as Holder)[key] ??= { salt: randomBytes(32), limits: new Map() });
  const hashed = createHmac("sha256", state.salt).update(email.toLowerCase()).digest("hex");
  for (const [scope, value, limit, windowMs] of [["address", clientAddress(headers, env), 20, 60_000], ["identity", hashed, identity.limit, identity.windowMs]] as const) {
    if (scope === "identity" && (group === "all" || !email)) continue;
    const bucket = `${group}:${scope}`;
    let limiter = state.limits.get(bucket);
    if (!limiter) { limiter = createLimiter({ limit, windowMs, maxKeys: 5000 }); state.limits.set(bucket, limiter); }
    const result = limiter.take(value, now);
    if (!result.ok) return Response.json({ message: "Trop de tentatives, réessayez dans quelques minutes." }, { status: 429, headers: { "cache-control": "no-store", "retry-after": String(result.retryAfterSeconds) } });
  }
  return null;
}
