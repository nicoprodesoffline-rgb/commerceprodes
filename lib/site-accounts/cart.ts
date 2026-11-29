/** Cercle C, PR 5 : le panier du compte, côté serveur. Le propriétaire vient toujours de la session, jamais du corps de la requête. */
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { accountsEnabled, type Env } from "./config";
import { MAX_LINES, MAX_QUANTITY, lineIdentity, type CartLine } from "./cart-sync";

/** Interrupteur « Sauvegarde du panier du compte » : éteint par défaut, et fermé tant que les comptes le sont. */
export const accountCartEnabled = (env: Env = process.env): boolean => accountsEnabled(env) && env.SITE_ACCOUNT_CART_ENABLED === "1";
export const CART_BODY_LIMIT = 65_536;
export type StoredCart = { revision: number; ack_sequence: number | null; lines: CartLine[] };
export const ownerToken = (userId: string): string => createHash("sha256").update(`panier:${userId}`).digest("hex").slice(0, 16);

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
function line(raw: unknown): CartLine | null {
  if (!isRecord(raw)) return null;
  const keys = Object.keys(raw).sort().join(",");
  if (keys !== "axes,family_name,family_slug,public_item_key,quantity,variant_axes") return null;
  const { public_item_key: key, variant_axes: va, quantity, family_name: name, family_slug: slug, axes } = raw;
  if (typeof key !== "string" || !/^PI-[0-9A-Z]{9}$/.test(key) || !isRecord(va) || Object.keys(va).length > 16) return null;
  if (!Object.entries(va).every(([k, v]) => text(k, 64) && text(v, 128))) return null;
  if (!Number.isSafeInteger(quantity) || (quantity as number) < 1 || (quantity as number) > MAX_QUANTITY || !text(name, 200) || !text(slug, 200)) return null;
  if (!Array.isArray(axes) || axes.length > 16) return null;
  const shown: { label: string; value: string }[] = [];
  for (const a of axes) {
    if (!isRecord(a) || Object.keys(a).sort().join(",") !== "label,value" || !text(a.label, 80) || !text(a.value, 128)) return null;
    shown.push({ label: a.label, value: a.value });
  }
  return { public_item_key: key, variant_axes: va as Record<string, string>, quantity: quantity as number, family_name: name, family_slug: slug, axes: shown };
}
/** Corps accepté tel quel ou refusé en entier : champs exacts, au plus 100 lignes, aucune ligne en double. */
export function parseCartBody(body: Record<string, unknown>): { owner: string; base: number; ack: number | null; lines: CartLine[] } | null {
  if (Object.keys(body).sort().join(",") !== "ack_sequence,base_revision,lines,owner") return null;
  const { owner, base_revision: base, ack_sequence: ack, lines } = body;
  if (typeof owner !== "string" || !/^[a-f0-9]{16}$/.test(owner)) return null;
  if (!Number.isSafeInteger(base) || (base as number) < 0 || !(ack === null || (Number.isSafeInteger(ack) && (ack as number) >= 0 && (ack as number) <= 2_147_483_647))) return null;
  if (!Array.isArray(lines) || lines.length > MAX_LINES) return null;
  const out: CartLine[] = [];
  const seen = new Set<string>();
  for (const raw of lines) {
    const l = line(raw);
    if (l === null || seen.has(lineIdentity(l))) return null;
    seen.add(lineIdentity(l));
    out.push(l);
  }
  return { owner, base: base as number, ack: ack as number | null, lines: out };
}
export async function readCart(pool: Pool, userId: string): Promise<StoredCart> {
  const { rows } = await pool.query<{ revision: number; ack_sequence: number | null; lines: CartLine[] }>("SELECT revision, ack_sequence, lines FROM site_account_cart WHERE user_id = $1", [userId]);
  return rows[0] ?? { revision: 0, ack_sequence: null, lines: [] };
}
/** Une seule instruction : l'écriture réussit seulement si la révision de départ est encore la courante (deux écrans en même temps : un seul gagne, l'autre reçoit l'état courant). */
export async function saveCart(pool: Pool, userId: string, input: { base: number; ack: number | null; lines: CartLine[] }): Promise<{ ok: true; cart: StoredCart } | { ok: false; cart: StoredCart }> {
  const lines = JSON.stringify(input.lines);
  const { rows } = input.base === 0
    ? await pool.query<{ revision: number }>("INSERT INTO site_account_cart (user_id, revision, ack_sequence, lines) VALUES ($1, 1, $2, $3::jsonb) ON CONFLICT (user_id) DO NOTHING RETURNING revision", [userId, input.ack, lines])
    : await pool.query<{ revision: number }>("UPDATE site_account_cart SET revision = revision + 1, ack_sequence = $3, lines = $4::jsonb, updated_at = now() WHERE user_id = $1 AND revision = $2 RETURNING revision", [userId, input.base, input.ack, lines]);
  if (rows[0]) return { ok: true, cart: { revision: rows[0].revision, ack_sequence: input.ack, lines: input.lines } };
  return { ok: false, cart: await readCart(pool, userId) };
}
