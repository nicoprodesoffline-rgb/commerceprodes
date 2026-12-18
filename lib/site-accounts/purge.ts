import type { Pool, PoolClient } from "pg";
import { accountConfig, type Env } from "./config";
import { eraseAccount, erasureEnabled } from "./erasure";
import { accountMail } from "./mail";

/**
 * Cercle C : purge des comptes inactifs. Inactif = aucune connexion (ni création, ni session) ET aucune demande ni commande rattachée au compte,
 * ou faite avec son adresse confirmée (la règle de « Mes demandes » et de l'effacement), depuis 1 095 jours (la durée de la migration 029).
 * 30 jours avant, un préavis ; l'effacement, par le chemin existant, n'a lieu que 30 jours au moins après l'ENVOI PROUVÉ de ce préavis (heure
 * rendue par le transport). Le site n'a aucun transport réel : sans transport passé par l'appelant, rien n'est écrit ni effacé, quels que soient
 * les réglages (un fichier écrit n'est pas un envoi).
 *
 * Inscription JAMAIS confirmée (décision de l'Owner du 18/12) : effacée par le même chemin 30 jours après l'inscription, SANS préavis ni e-mail.
 * GARDE : permise seulement avec le même transport réel que les préavis, preuve que le site peut envoyer le lien de confirmation. Sans lui,
 * personne ne peut confirmer : rien n'est effacé, quels que soient les réglages et `apply` (l'essai à blanc liste seulement). Il faut EN PLUS,
 * pour CETTE inscription, un lien de confirmation dont l'envoi est prouvé depuis 30 jours (`recordConfirmationDelivery`) : les inscriptions
 * anciennes qui n'en ont jamais reçu restent. Pour une nouvelle inscription, les deux dates coïncident.
 * L'heure est un paramètre, la fonction est idempotente et ne planifie rien.
 */
/** L'envoi réel d'un préavis : rend l'heure de l'envoi, ou lève. Aucune implémentation dans le site ; jamais choisie par une variable d'environnement. */
export type NoticeTransport = { send(message: { to: string; subject: string; body: string }): Promise<Date> };
export const INACTIVE_DAYS = 1095;
export const WARNING_DAYS = 30;
export const UNCONFIRMED_DAYS = 30;
const DAY = 86_400_000;

/** Fermé sauf `SITE_ACCOUNT_PURGE_ENABLED=1`, et seulement si l'effacement du compte est lui-même ouvert. */
export const purgeEnabled = (env: Env = process.env): boolean => erasureEnabled(env) && env.SITE_ACCOUNT_PURGE_ENABLED === "1";

/** Identifiants de compte seulement : jamais une adresse, un nom ni un texte de message. */
export type PurgeReport = {
  state: "eteint" | "sans_envoi_reel" | "deja_en_cours" | "a_blanc" | "fait";
  warned: string[]; purged: string[]; cancelled: string[]; waiting: string[]; failed: string[];
  /** Inscriptions jamais confirmées effacées (à blanc : qui le seraient). */
  unconfirmed: string[];
};

const requests = (table: "site_quote_request" | "site_order", ref: "quote_ref" | "order_ref", kind: "quote_request" | "order") => `
      SELECT max(d.created_at_utc::timestamptz) FROM site_account_request a JOIN ${table} d ON d.${ref} = a.request_ref WHERE a.user_id = u.id AND a.kind = '${kind}'
    ), (
      SELECT max(d.created_at_utc::timestamptz) FROM ${table} d WHERE u."emailVerified" AND d.coordinates_erased_at IS NULL AND lower(d.contact ->> 'email') = lower(u.email)`;
/** La dernière activité d'un compte `u`, à la milliseconde (relue telle quelle depuis JavaScript). */
const ACTIVITY = `date_trunc('milliseconds', greatest(u."createdAt", u."lastLoginAt",
    (SELECT max(s."lastSeenAt") FROM site_account_session s WHERE s."userId" = u.id), (${requests("site_quote_request", "quote_ref", "quote_request")}
    ), (${requests("site_order", "order_ref", "order")})))`;

type Row = { id: string; email: string; activity: Date; noticed: Date | null; due_at: Date | null; delivered_at: Date | null };

const frenchDay = (at: Date): string => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" }).format(at);
const notice = (due: Date, origin: string) => ({
  subject: "Votre compte PRODES sera bientôt supprimé",
  body: `Votre compte sera supprimé le ${frenchDay(due)} faute d’activité. Connectez-vous avant cette date pour le garder :\n${origin}/compte`,
});
const ALREADY = "ACCOUNT_PURGE_ALREADY_WARNED";

/**
 * Écrit le préavis et sa trace dans la même transaction, l'envoie, puis pose la preuve d'envoi. Sans preuve (envoi en échec), le préavis ne
 * vaut rien : le passage suivant prévient de nouveau et les 30 jours repartent.
 */
async function warn(pool: Pool, env: Env, row: Row, due: Date, now: Date, transport: NoticeTransport): Promise<boolean> {
  const text = notice(due, accountConfig(env).origin);
  try {
    await accountMail(pool, env, row, "inactivity_notice", undefined, {
      text,
      inTransaction: async (client: PoolClient) => {
        const kept = await client.query(`INSERT INTO site_account_purge_notice (user_id, activity_at, due_at, written_at) VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id) DO UPDATE SET activity_at = EXCLUDED.activity_at, due_at = EXCLUDED.due_at, written_at = EXCLUDED.written_at, delivered_at = NULL
            WHERE site_account_purge_notice.activity_at IS DISTINCT FROM EXCLUDED.activity_at OR site_account_purge_notice.delivered_at IS NULL`, [row.id, row.activity, due, now]);
        if (!kept.rowCount) throw new Error(ALREADY);
      },
    });
  } catch (error) {
    if ((error as Error).message === ALREADY) return false;
    throw error;
  }
  const delivered = await transport.send({ to: row.email, ...text });
  if (!(delivered instanceof Date) || Number.isNaN(delivered.getTime())) throw new Error("ACCOUNT_PURGE_NO_PROOF");
  await pool.query("UPDATE site_account_purge_notice SET delivered_at = $3 WHERE user_id = $1 AND activity_at = $2", [row.id, row.activity, delivered]);
  return true;
}

/** Sous le verrou du compte, juste avant d'effacer : compte confirmé, préavis envoyé et toujours valable pour l'activité actuelle. */
const stillDue = (userId: string, activity: Date) => async (client: PoolClient): Promise<boolean> =>
  (await client.query(`SELECT 1 FROM site_account_user u JOIN site_account_purge_notice n ON n.user_id = u.id
      WHERE u.id = $1 AND u."emailVerified" AND n.delivered_at IS NOT NULL AND n.activity_at = $2 AND ${ACTIVITY} = $2`, [userId, activity])).rowCount === 1;

/** À appeler par l'envoi réel du lien de confirmation, avec l'heure qu'il rend. La première preuve reste. */
export async function recordConfirmationDelivery(pool: Pool, userId: string, deliveredAt: Date): Promise<void> {
  if (!(deliveredAt instanceof Date) || Number.isNaN(deliveredAt.getTime())) throw new Error("ACCOUNT_CONFIRM_NO_PROOF");
  await pool.query("INSERT INTO site_account_confirm_delivery (user_id, delivered_at) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING", [userId, deliveredAt]);
}

/** Jamais confirmée, inscrite et son lien envoyé depuis assez longtemps (`$1` : la date limite). */
const UNCONFIRMED = `FROM site_account_user u JOIN site_account_confirm_delivery c ON c.user_id = u.id
    WHERE NOT u."emailVerified" AND u."createdAt" <= $1 AND c.delivered_at <= $1`;
/** La même condition, relue sous le verrou du compte. */
const stillUnconfirmed = (userId: string, limit: Date) => async (client: PoolClient): Promise<boolean> =>
  (await client.query(`SELECT 1 ${UNCONFIRMED} AND u.id = $2`, [limit, userId])).rowCount === 1;

async function dropUnconfirmed(pool: Pool, env: Env, now: Date, apply: boolean, report: PurgeReport): Promise<void> {
  const limit = new Date(now.getTime() - UNCONFIRMED_DAYS * DAY);
  const { rows } = await pool.query<{ id: string }>(`SELECT u.id ${UNCONFIRMED} ORDER BY u.id`, [limit]);
  for (const { id } of rows) {
    try {
      if (!apply || await eraseAccount(pool, env, id, stillUnconfirmed(id, limit), { notify: false })) report.unconfirmed.push(id);
    } catch {
      report.failed.push(id);
      console.error("[site-accounts] ACCOUNT_PURGE_FAILED");
    }
  }
}

type Options = { now: Date; apply: boolean; transport?: NoticeTransport | undefined };

export async function purgeInactiveAccounts(pool: Pool, env: Env, { now, apply, transport }: Options): Promise<PurgeReport> {
  const report: PurgeReport = { state: "a_blanc", warned: [], purged: [], cancelled: [], waiting: [], failed: [], unconfirmed: [] };
  if (!purgeEnabled(env)) return { ...report, state: "eteint" };
  if (!apply) {
    await dropUnconfirmed(pool, env, now, false, report);
    return scan(pool, env, now, report, null);
  }
  // Un seul passage qui écrit à la fois : jamais deux préavis envoyés pour le même compte.
  const lock = await pool.connect();
  try {
    const got = await lock.query<{ ok: boolean }>("SELECT pg_try_advisory_lock(hashtextextended('account-purge', 0)) AS ok");
    if (!got.rows[0]?.ok) return { ...report, state: "deja_en_cours" };
    try {
      report.state = transport ? "fait" : "sans_envoi_reel";
      if (transport) await dropUnconfirmed(pool, env, now, true, report);
      else console.warn("[site-accounts] effacement des inscriptions non confirmées impossible : aucun envoi réel de confirmation");
      return await scan(pool, env, now, report, transport ?? null);
    }
    finally { await lock.query("SELECT pg_advisory_unlock(hashtextextended('account-purge', 0))"); }
  } finally { lock.release(); }
}

/** `transport` nul : rien n'est écrit, seules les listes sont établies. */
async function scan(pool: Pool, env: Env, now: Date, report: PurgeReport, transport: NoticeTransport | null): Promise<PurgeReport> {
  const threshold = new Date(now.getTime() - (INACTIVE_DAYS - WARNING_DAYS) * DAY);
  const { rows } = await pool.query<Row>(`SELECT * FROM (
      SELECT u.id, u.email, ${ACTIVITY} AS activity, n.activity_at AS noticed, n.due_at, n.delivered_at
        FROM site_account_user u LEFT JOIN site_account_purge_notice n ON n.user_id = u.id WHERE u."emailVerified"
    ) c WHERE noticed IS NOT NULL OR activity <= $1 ORDER BY id`, [threshold]);
  for (const row of rows) {
    try {
      const same = row.noticed !== null && row.noticed.getTime() === row.activity.getTime();
      if (row.noticed !== null && !same) {
        report.cancelled.push(row.id);
        if (transport) await pool.query("DELETE FROM site_account_purge_notice WHERE user_id = $1 AND activity_at = $2", [row.id, row.noticed]);
      }
      if (row.activity > threshold) continue;
      if (!same || row.delivered_at === null) {
        const due = new Date(Math.max(row.activity.getTime() + INACTIVE_DAYS * DAY, now.getTime() + WARNING_DAYS * DAY));
        if (!transport || await warn(pool, env, row, due, now, transport)) report.warned.push(row.id);
      } else if (now >= row.due_at! && now.getTime() >= row.delivered_at.getTime() + WARNING_DAYS * DAY) {
        // Sans transport réel, rien n’est « effacé » : le compte reste en attente. Seul l’essai à blanc liste ce qui le serait.
        if (!transport) (report.state === "sans_envoi_reel" ? report.waiting : report.purged).push(row.id);
        else if (await eraseAccount(pool, env, row.id, stillDue(row.id, row.activity))) report.purged.push(row.id);
      } else report.waiting.push(row.id);
    } catch {
      report.failed.push(row.id);
      console.error("[site-accounts] ACCOUNT_PURGE_FAILED");
    }
  }
  return report;
}
