import type { Pool, PoolClient } from "pg";
import { ackMailMode } from "../site-ack-mail/config";
import { accountConfig, type Env } from "./config";
import { eraseAccount, erasureEnabled } from "./erasure";
import { accountMail } from "./mail";

/**
 * Cercle C : purge des comptes inactifs. Inactif = aucune connexion (ni création, ni session) ET aucune demande ni commande rattachée au compte,
 * ou faite avec son adresse confirmée (la règle de « Mes demandes » et de l'effacement), depuis 1 095 jours (la durée de la migration 029).
 * 30 jours avant, un préavis en fichier ; l'effacement, par le chemin existant, n'a lieu que 30 jours au moins après ce préavis. L'heure est
 * un paramètre, la fonction est idempotente et ne planifie rien.
 */
export const INACTIVE_DAYS = 1095;
export const WARNING_DAYS = 30;
const DAY = 86_400_000;

/** Fermé sauf `SITE_ACCOUNT_PURGE_ENABLED=1`, et seulement si l'effacement du compte est lui-même ouvert. */
export const purgeEnabled = (env: Env = process.env): boolean => erasureEnabled(env) && env.SITE_ACCOUNT_PURGE_ENABLED === "1";

/** Identifiants de compte seulement : jamais une adresse, un nom ni un texte de message. */
export type PurgeReport = {
  state: "eteint" | "mail_hors_fichier" | "a_blanc" | "fait";
  warned: string[]; purged: string[]; cancelled: string[]; waiting: string[]; failed: string[];
};

const requests = (table: "site_quote_request" | "site_order", ref: "quote_ref" | "order_ref", kind: "quote_request" | "order") => `
      SELECT max(d.created_at_utc::timestamptz) FROM site_account_request a JOIN ${table} d ON d.${ref} = a.request_ref WHERE a.user_id = u.id AND a.kind = '${kind}'
    ), (
      SELECT max(d.created_at_utc::timestamptz) FROM ${table} d WHERE u."emailVerified" AND d.coordinates_erased_at IS NULL AND lower(d.contact ->> 'email') = lower(u.email)`;
/** La dernière activité d'un compte `u`, à la milliseconde (relue telle quelle depuis JavaScript). */
const ACTIVITY = `date_trunc('milliseconds', greatest(u."createdAt", u."lastLoginAt",
    (SELECT max(s."lastSeenAt") FROM site_account_session s WHERE s."userId" = u.id), (${requests("site_quote_request", "quote_ref", "quote_request")}
    ), (${requests("site_order", "order_ref", "order")})))`;

type Row = { id: string; email: string; activity: Date; noticed: Date | null; due_at: Date | null; sent_at: Date | null };

const frenchDay = (at: Date): string => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" }).format(at);
const notice = (due: Date, origin: string) => ({
  subject: "Votre compte PRODES sera bientôt supprimé",
  body: `Votre compte sera supprimé le ${frenchDay(due)} faute d’activité. Connectez-vous avant cette date pour le garder :\n${origin}/compte`,
});
const ALREADY = "ACCOUNT_PURGE_ALREADY_WARNED";

/** Écrit le préavis et sa trace dans la même transaction : jamais un message sans trace, ni deux pour la même activité. */
async function warn(pool: Pool, env: Env, row: Row, due: Date, now: Date): Promise<boolean> {
  try {
    await accountMail(pool, env, row, "inactivity_notice", undefined, {
      text: notice(due, accountConfig(env).origin),
      inTransaction: async (client: PoolClient) => {
        const kept = await client.query(`INSERT INTO site_account_purge_notice (user_id, activity_at, due_at, sent_at) VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id) DO UPDATE SET activity_at = EXCLUDED.activity_at, due_at = EXCLUDED.due_at, sent_at = EXCLUDED.sent_at
            WHERE site_account_purge_notice.activity_at IS DISTINCT FROM EXCLUDED.activity_at`, [row.id, row.activity, due, now]);
        if (!kept.rowCount) throw new Error(ALREADY);
      },
    });
    return true;
  } catch (error) {
    if ((error as Error).message === ALREADY) return false;
    throw error;
  }
}

/** Sous le verrou du compte, juste avant d'effacer : le préavis vaut toujours pour l'activité actuelle. */
const stillDue = (userId: string, activity: Date) => async (client: PoolClient): Promise<boolean> =>
  (await client.query(`SELECT 1 FROM site_account_user u JOIN site_account_purge_notice n ON n.user_id = u.id
      WHERE u.id = $1 AND n.activity_at = $2 AND ${ACTIVITY} = $2`, [userId, activity])).rowCount === 1;

export async function purgeInactiveAccounts(pool: Pool, env: Env, { now, apply }: { now: Date; apply: boolean }): Promise<PurgeReport> {
  const report: PurgeReport = { state: apply ? "fait" : "a_blanc", warned: [], purged: [], cancelled: [], waiting: [], failed: [] };
  if (!purgeEnabled(env)) return { ...report, state: "eteint" };
  // Un préavis gardé en base sans fichier n'est pas parti : hors du mode fichier, ni préavis ni effacement.
  if (ackMailMode(env) !== "fichier") return { ...report, state: "mail_hors_fichier" };
  const threshold = new Date(now.getTime() - (INACTIVE_DAYS - WARNING_DAYS) * DAY);
  const { rows } = await pool.query<Row>(`SELECT * FROM (
      SELECT u.id, u.email, ${ACTIVITY} AS activity, n.activity_at AS noticed, n.due_at, n.sent_at
        FROM site_account_user u LEFT JOIN site_account_purge_notice n ON n.user_id = u.id
    ) c WHERE noticed IS NOT NULL OR activity <= $1 ORDER BY id`, [threshold]);
  for (const row of rows) {
    try {
      const valid = row.noticed !== null && row.noticed.getTime() === row.activity.getTime();
      if (row.noticed !== null && !valid) {
        report.cancelled.push(row.id);
        if (apply) await pool.query("DELETE FROM site_account_purge_notice WHERE user_id = $1 AND activity_at = $2", [row.id, row.noticed]);
      }
      if (row.activity > threshold) continue;
      if (!valid) {
        const due = new Date(Math.max(row.activity.getTime() + INACTIVE_DAYS * DAY, now.getTime() + WARNING_DAYS * DAY));
        if (!apply || await warn(pool, env, row, due, now)) report.warned.push(row.id);
      } else if (now >= row.due_at! && now.getTime() >= row.sent_at!.getTime() + WARNING_DAYS * DAY) {
        if (!apply || await eraseAccount(pool, env, row.id, stillDue(row.id, row.activity))) report.purged.push(row.id);
      } else report.waiting.push(row.id);
    } catch {
      report.failed.push(row.id);
      console.error("[site-accounts] ACCOUNT_PURGE_FAILED");
    }
  }
  return report;
}
