import type { Pool } from "pg";
import { checkAddress, type Address } from "../site-requests/fields";
import { accountsEnabled, type Env } from "./config";

/** Cercle C, PR 4 : le carnet du compte est fermé sauf `SITE_ACCOUNT_BOOK_ENABLED=1`, et seulement si les comptes sont ouverts. */
export const accountBookEnabled = (env: Env = process.env): boolean => accountsEnabled(env) && env.SITE_ACCOUNT_BOOK_ENABLED === "1";

export const MAX_DELIVERY_ADDRESSES = 20;
/** Écritures acceptées par compte : 30 en 10 minutes, refus de validation non comptés (EC, 29/11). */
export const BOOK_WRITES = { limit: 30, windowMs: 600_000 };
export const ADDRESS_INVALID = "Complétez le nom, l’adresse, le code postal et la ville.";
export const PROFILE_INVALID = "Complétez le nom, un téléphone valide et votre catégorie.";
export const CUSTOMER_TYPES = ["collectivite", "particulier", "entreprise", "autres"] as const;
export type AddressKind = "delivery" | "billing";
export type BookAddress = Address & { id: string; kind: AddressKind };
export type Profile = { name: string; email: string; phone: string; customerType: string };
export type Book = { profile: Profile; delivery: BookAddress[]; billing: BookAddress | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const validAddressId = (id: string): boolean => UUID.test(id);

/** Les mêmes règles qu'à l'inscription (PR 2) ; l'e-mail ne change pas ici. */
export function checkProfile(body: Record<string, unknown>): Omit<Profile, "email"> | null {
  const { name, phone, customerType } = body;
  if (typeof name !== "string" || !name.trim() || name.length > 120 || /[\x00-\x1f\x7f]/.test(name)) return null;
  if (typeof phone !== "string" || !/^[+0-9 ().-]{6,30}$/.test(phone) || phone.replace(/\D/g, "").length < 6) return null;
  if (typeof customerType !== "string" || !(CUSTOMER_TYPES as readonly string[]).includes(customerType)) return null;
  return { name: name.trim(), phone: phone.trim(), customerType };
}

/** Le message de refus d'une écriture du carnet mal remplie, ou null si elle peut être tentée. Pure, sans lecture de base. */
export function checkBookWrite(rest: string, body: Record<string, unknown>): string | null {
  if (rest === "profil") return checkProfile(body) ? null : PROFILE_INVALID;
  if (rest === "adresses") return (body.kind === "delivery" || body.kind === "billing") && checkAddress(body).ok ? null : ADDRESS_INVALID;
  if (/^adresses\/[0-9a-f-]{36}$/.test(rest)) return checkAddress(body).ok ? null : ADDRESS_INVALID;
  return null;
}

type Row = { id: string; kind: AddressKind; name: string; line1: string; line2: string | null; postal_code: string; city: string; country: "FR" };
const toAddress = (r: Row): BookAddress => ({ id: r.id, kind: r.kind, name: r.name, line1: r.line1, line2: r.line2, postal_code: r.postal_code, city: r.city, country: r.country });

export async function readBook(pool: Pool, userId: string): Promise<Book | null> {
  const user = await pool.query<Profile>('SELECT name, email, phone, "customerType" FROM site_account_user WHERE id = $1', [userId]);
  const profile = user.rows[0];
  if (!profile) return null;
  const { rows } = await pool.query<Row>(
    "SELECT id, kind, name, line1, line2, postal_code, city, country FROM site_account_address WHERE user_id = $1 ORDER BY kind, created_at, id", [userId]);
  return { profile, delivery: rows.filter((r) => r.kind === "delivery").map(toAddress), billing: rows.filter((r) => r.kind === "billing").map(toAddress)[0] ?? null };
}

export async function updateProfile(pool: Pool, userId: string, body: Record<string, unknown>): Promise<"ok" | "invalid"> {
  const profile = checkProfile(body);
  if (!profile) return "invalid";
  await pool.query('UPDATE site_account_user SET name = $2, phone = $3, "customerType" = $4, "updatedAt" = now() WHERE id = $1', [userId, profile.name, profile.phone, profile.customerType]);
  return "ok";
}

/**
 * Ajoute une adresse. La facturation est unique : une nouvelle facturation remplace l'ancienne. Les livraisons sont limitées à
 * 20 ; le compte est verrouillé le temps de l'ajout pour que deux ajouts simultanés ne dépassent pas la limite.
 */
export async function addAddress(pool: Pool, userId: string, body: Record<string, unknown>): Promise<{ id: string } | "invalid" | "full"> {
  const kind = body.kind === "billing" ? "billing" : body.kind === "delivery" ? "delivery" : null;
  const address = checkAddress(body);
  if (!kind || !address.ok) return "invalid";
  const a = address.value;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM site_account_user WHERE id = $1 FOR UPDATE", [userId]);
    if (kind === "delivery") {
      const n = await client.query<{ n: number }>("SELECT count(*)::int AS n FROM site_account_address WHERE user_id = $1 AND kind = 'delivery'", [userId]);
      if ((n.rows[0]?.n ?? 0) >= MAX_DELIVERY_ADDRESSES) { await client.query("ROLLBACK"); return "full"; }
    } else {
      await client.query("DELETE FROM site_account_address WHERE user_id = $1 AND kind = 'billing'", [userId]);
    }
    const r = await client.query<{ id: string }>(
      "INSERT INTO site_account_address (user_id, kind, name, line1, line2, postal_code, city) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
      [userId, kind, a.name, a.line1, a.line2, a.postal_code, a.city]);
    await client.query("COMMIT");
    return { id: r.rows[0]!.id };
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

/** Modifie une adresse du compte. Une adresse d'un autre compte et une adresse inconnue donnent la même réponse. */
export async function updateAddress(pool: Pool, userId: string, id: string, body: Record<string, unknown>): Promise<"ok" | "invalid" | "unknown"> {
  if (!validAddressId(id)) return "unknown";
  const address = checkAddress(body);
  if (!address.ok) return "invalid";
  const a = address.value;
  const r = await pool.query("UPDATE site_account_address SET name = $3, line1 = $4, line2 = $5, postal_code = $6, city = $7, updated_at = now() WHERE id = $1 AND user_id = $2",
    [id, userId, a.name, a.line1, a.line2, a.postal_code, a.city]);
  return r.rowCount ? "ok" : "unknown";
}

export async function removeAddress(pool: Pool, userId: string, id: string): Promise<"ok" | "unknown"> {
  if (!validAddressId(id)) return "unknown";
  const r = await pool.query("DELETE FROM site_account_address WHERE id = $1 AND user_id = $2", [id, userId]);
  return r.rowCount ? "ok" : "unknown";
}
