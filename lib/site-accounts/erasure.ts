import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { Pool, PoolClient } from "pg";
import { ackMailMode, privateAckDirectory } from "../site-ack-mail/config";
import { accountsEnabled, type Env } from "./config";
import { MAX_ORDERS, MAX_REFS, ORDERS_VERSION, byteOrder, validateErasureAck, validateErasureOrders, type Order } from "./erasure-contract";
import { currentAccountTexts } from "./texts";
import type { CommerceDocument } from "../site-commerce/document";

/**
 * Cercle C, PR 8 : le client efface son compte. Fermé sauf `SITE_ACCOUNT_ERASURE_ENABLED=1`, et seulement si les comptes sont ouverts.
 *
 * Au clic, une transaction : les demandes de même e-mail confirmé se rattachent (règle de « Mes demandes »), leurs références entrent dans
 * un ordre (`site_account_erasure`), leurs coordonnées et PDF sont effacés sur le site, puis le compte est supprimé avec tout ce qui lui
 * est rattaché (sessions, mot de passe, deuxième preuve, liens, messages, panier, rattachements) ; les fichiers des messages déjà écrits
 * entrent dans une file durable et sont supprimés après la validation. La Factory lit l'ordre et répond par un accusé ; « effacement
 * effectué » se lit alors par le lien privé.
 */
export const erasureEnabled = (env: Env = process.env): boolean => accountsEnabled(env) && env.SITE_ACCOUNT_ERASURE_ENABLED === "1";
export const NOTICE_DAYS = 7;
/** Revue c3 : interrupteur éteint, le suivi le dit avec les mots du client plutôt qu'« Introuvable. ». */
export const ERASURE_CLOSED = "La fermeture des comptes et son suivi sont momentanément indisponibles. Réessayez plus tard.";
const hash = (token: string): string => createHash("sha256").update(token).digest("hex");
const instant = (at: Date): string => at.toISOString().replace(/\.\d{3}Z$/, "Z");
const ignoreMissing = (error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; };

export type ErasureResult = { token: string; orders: string[] };

/**
 * L'adresse pour « effacement effectué » (décision d'EC, en attente de l'Owner) : gardée seule, au plus sept jours. Ne rien garder
 * revient à retirer cet appel et la table `site_account_erasure_notice`.
 */
async function keepAddressForNotice(client: PoolClient, statusHash: string, email: string): Promise<void> {
  await client.query(`INSERT INTO site_account_erasure_notice (status_hash, recipient, keep_until) VALUES ($1, $2, now() + make_interval(days => $3))`, [statusHash, email, NOTICE_DAYS]);
}

/**
 * Les fichiers privés qui portent une coordonnée, quel que soit le mode du moment (un fichier écrit avant un passage au mode gardé
 * compte aussi) : messages du compte et accusés des demandes effacées. Mis en file dans la transaction, dus tout de suite.
 */
async function queueAccountFiles(client: PoolClient, userId: string, refs: string[]): Promise<void> {
  await client.query(`INSERT INTO site_account_erasure_file (name, due_at)
      SELECT 'compte-' || id || '.eml', now() FROM site_account_mail WHERE user_id=$1 AND file_written_at IS NOT NULL
      UNION SELECT number || '-' || to_char(created_at AT TIME ZONE 'UTC', 'YYYYMMDD"T"HH24MISSMS"Z"') || '.eml', now() FROM site_ack_mail WHERE object_ref = ANY($2::text[]) AND mode='fichier'
    ON CONFLICT (name) DO NOTHING`, [userId, refs]);
}

/**
 * L'entretien, repris à chaque geste de l'effacement et à chaque relève des événements par la Factory : adresses gardées au-delà de sept
 * jours oubliées, fichiers dus supprimés. Sans dossier des messages réglé, la file attend. Ne lève jamais : une panne se reprend au geste suivant.
 */
export async function erasureHousekeeping(pool: Pool, env: Env = process.env): Promise<{ forgotten: number; removed: number }> {
  let forgotten = 0, removed = 0;
  try {
    forgotten = (await pool.query<{ n: number }>("SELECT site_account_erasure_forget_addresses() AS n")).rows[0]?.n ?? 0;
    if (!env.SITE_ACK_MAIL_DIR) return { forgotten, removed };
    const directory = privateAckDirectory(env.SITE_ACK_MAIL_DIR);
    const due = await pool.query<{ name: string }>("SELECT name FROM site_account_erasure_file WHERE due_at <= now() ORDER BY due_at, name LIMIT 500");
    let refused = 0;
    for (const { name } of due.rows) {
      // Un fichier refusé n'arrête pas les autres : il reste en file, les suivants partent.
      try {
        await unlink(/* turbopackIgnore: true */ join(directory, name)).catch(ignoreMissing);
        await pool.query("DELETE FROM site_account_erasure_file WHERE name=$1", [name]);
        removed++;
      } catch { refused++; }
    }
    if (refused) console.error(`[site-accounts] ACCOUNT_ERASURE_FILES_DEFERRED n=${refused}`);
  } catch { console.error("[site-accounts] ACCOUNT_ERASURE_HOUSEKEEPING_DEFERRED"); }
  return { forgotten, removed };
}

/**
 * Efface le compte `userId` (session déjà vérifiée et réauthentifiée par l'appelant, ou purge après préavis). `guard` est relu une fois le
 * compte verrouillé. `null` : le compte n'existe plus, ou la garde a refusé. `notify: false` : aucune adresse gardée, donc aucun message
 * « effacement effectué » (inscription jamais confirmée : l'adresse n'a jamais été prouvée).
 *
 * Contrat : un compte sans aucune demande liée est effacé SANS ordre vers la Factory (`orders` vide au retour) ; la liste est lue dans la
 * même transaction que la suppression, la clôture n'attend aucun accusé, et le message de fin est écrit tout de suite.
 */
export async function eraseAccount(pool: Pool, env: Env, userId: string, guard?: (client: PoolClient) => Promise<boolean>, { notify = true }: { notify?: boolean } = {}): Promise<ErasureResult | null> {
  const client = await pool.connect();
  let released = false;
  try {
    await client.query("BEGIN");
    const user = await client.query<{ email: string; verified: boolean }>('SELECT email, "emailVerified" AS verified FROM site_account_user WHERE id=$1 FOR UPDATE', [userId]);
    const row = user.rows[0];
    if (!row || (guard && !await guard(client))) { await client.query("ROLLBACK"); return null; }
    // Rattachement de « Mes demandes » : une demande faite avec cette adresse mais jamais ouverte dans le compte est aussi effacée.
    if (row.verified) await client.query(
      `INSERT INTO site_account_request (user_id, kind, request_ref)
         SELECT $1, 'quote_request', quote_ref FROM site_quote_request WHERE coordinates_erased_at IS NULL AND number IS NOT NULL AND lower(contact ->> 'email') = lower($2)
         UNION ALL SELECT $1, 'order', order_ref FROM site_order WHERE coordinates_erased_at IS NULL AND number IS NOT NULL AND lower(contact ->> 'email') = lower($2)
       ON CONFLICT (kind, request_ref) DO NOTHING`, [userId, row.email]);
    const linked = await client.query<{ request_ref: string }>('SELECT request_ref FROM site_account_request WHERE user_id=$1 ORDER BY request_ref COLLATE "C"', [userId]);
    const refs = [...new Set(linked.rows.map((r) => r.request_ref))].sort(byteOrder);
    await queueAccountFiles(client, userId, refs);
    const token = randomBytes(32).toString("base64url");
    const statusHash = hash(token);
    const orders: string[] = [];
    // Un ordre par tranche de 500 références (contrat) ; aucune demande : aucun ordre.
    for (let start = 0; start < refs.length; start += MAX_REFS) {
      const { rows } = await client.query<{ order_id: string }>(
        `INSERT INTO site_account_erasure (order_id, requested_at, request_refs, status_hash)
           SELECT 'AE-' || to_char(now() AT TIME ZONE 'UTC', 'YYYY') || '-' || lpad(nextval('site_account_erasure_number')::text, 6, '0'),
                  date_trunc('second', now()), $1::text[], $2
         RETURNING order_id`, [refs.slice(start, start + MAX_REFS), statusHash]);
      orders.push(rows[0]!.order_id);
    }
    for (const ref of refs) await client.query("SELECT site_erase_request($1)", [ref]);
    // Les preuves BetterAuth sans clé étrangère : connexion en attente du second facteur, appareil de confiance, lien d'accès perdu.
    await client.query("DELETE FROM site_account_verification WHERE value=$1 OR identifier IN (SELECT verification_identifier FROM site_account_link WHERE user_id=$1 AND verification_identifier IS NOT NULL)", [userId]);
    await client.query("DELETE FROM site_account_user WHERE id=$1", [userId]);
    if (notify) await keepAddressForNotice(client, statusHash, row.email);
    await client.query("COMMIT");
    client.release(); released = true;
    if (notify && orders.length === 0) await writeNoticeNow(pool, env, statusHash);
    await erasureHousekeeping(pool, env);
    return { token, orders };
  } catch (error) {
    if (!released) await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { if (!released) client.release(); }
}

export type ErasureState = { state: "en_cours" | "effectue"; requested_at: string };

/** L'état lu par le lien privé : tous les ordres accusés = effectué. Lien inconnu : `null` (même réponse qu'un lien faux). */
export async function erasureState(pool: Pool, token: string, env: Env = process.env): Promise<ErasureState | null> {
  await erasureHousekeeping(pool, env);
  const { rows } = await pool.query<{ requested_at: Date; acked: boolean }>("SELECT requested_at, ack IS NOT NULL AS acked FROM site_account_erasure WHERE status_hash=$1", [hash(token)]);
  if (!rows.length) return null;
  return { state: rows.every((r) => r.acked) ? "effectue" : "en_cours", requested_at: instant(rows[0]!.requested_at) };
}

/** Le lot lu par la Factory : les 100 premiers ordres sans accusé, dans l'ordre des octets. Vérifié par le contrat avant de partir. */
export async function pendingErasureOrders(pool: Pool, env: Env = process.env): Promise<{ contract_version: string; orders: Order[] }> {
  await erasureHousekeeping(pool, env);
  const { rows } = await pool.query<{ order_id: string; requested_at: Date; request_refs: string[] }>(
    `SELECT order_id, requested_at, request_refs FROM site_account_erasure WHERE ack IS NULL ORDER BY order_id COLLATE "C" LIMIT ${MAX_ORDERS}`);
  const document = { contract_version: ORDERS_VERSION, orders: rows.map((r) => ({ order_id: r.order_id, requested_at: instant(r.requested_at), request_refs: [...r.request_refs].sort(byteOrder) })) };
  const check = validateErasureOrders(document);
  if (check.verdict !== "ACCEPTED") throw new Error(`ERASURE_ORDERS_INVALID:${check.verdict}`);
  return document;
}

export type AckOutcome = { status: 200; accepted: true } | { status: 400 | 404 | 409 | 422; code: string };
const canonical = (ack: Record<string, unknown>): string => JSON.stringify(Object.keys(ack).sort(byteOrder).map((k) => [k, ack[k]]));

/** Le texte « effacement effectué » : celui réglé dans la Factory (site_commerce.v2), sinon celui du site. */
export const ERASED_BUILTIN = { subject: "Votre compte PRODES est effacé", body: "Votre compte PRODES est effacé, ainsi que vos coordonnées dans vos demandes. Les numéros et montants de vos demandes restent chez PRODES." };
/** Compte sans aucune demande : rien à dire de demandes ni de coordonnées, ni le texte réglé qui en parle. */
export const ERASED_WITHOUT_REQUESTS = { subject: ERASED_BUILTIN.subject, body: "Votre compte PRODES est effacé." };
function erasedText(document: Pick<CommerceDocument, "contract_version" | "account_messages"> | null): { subject: string; body: string } {
  return (document?.contract_version === "site_commerce.v2" ? document.account_messages?.erased : undefined) ?? ERASED_BUILTIN;
}

/**
 * Tous les ordres du lien accusés : le message est écrit (mode fichier), puis l'adresse supprimée, dans la transaction de l'accusé. Le fichier
 * entre dans la file, dû à la fin des sept jours : l'adresse ne survit nulle part au-delà.
 */
async function writeNotice(client: PoolClient, env: Env, statusHash: string, fixed?: { subject: string; body: string }): Promise<string | null> {
  const open_ = await client.query("SELECT 1 FROM site_account_erasure WHERE status_hash=$1 AND ack IS NULL", [statusHash]);
  if (open_.rowCount) return null;
  const gone = await client.query<{ recipient: string; keep_until: Date }>("DELETE FROM site_account_erasure_notice WHERE status_hash=$1 AND keep_until > now() RETURNING recipient, keep_until", [statusHash]);
  await client.query("DELETE FROM site_account_erasure_notice WHERE status_hash=$1", [statusHash]);
  const recipient = gone.rows[0]?.recipient;
  if (!recipient || ackMailMode(env) !== "fichier") return null;
  const directory = privateAckDirectory(env.SITE_ACK_MAIL_DIR);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  privateAckDirectory(directory);
  const { subject, body } = fixed ?? erasedText(await currentAccountTexts(client));
  const id = randomUUID();
  const name = `compte-effacement-${id}.eml`;
  const file = join(directory, name);
  const created = new Date();
  await client.query("INSERT INTO site_account_erasure_file (name, due_at) VALUES ($1, $2)", [name, gone.rows[0]!.keep_until]);
  const handle = await open(/* turbopackIgnore: true */ file, "wx", 0o600);
  let written = false;
  try {
    // Même forme que les autres messages du compte : objet et corps encodés, aucun en-tête tiré d'une saisie.
    const mime = `From: compte@example.invalid\r\nTo: undisclosed-recipients:;\r\nSubject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=\r\nDate: ${created.toUTCString()}\r\nMessage-ID: <${id}@example.invalid>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(`Destinataire d'essai : ${recipient}\n\n${body}`).toString("base64").match(/.{1,76}/g)!.join("\r\n")}\r\n`;
    await handle.writeFile(mime); await handle.sync(); await handle.close();
    written = true;
  } finally {
    // Un fichier à moitié écrit ou mal fermé ne reste jamais : il porte l'adresse.
    if (!written) {
      await handle.close().catch(() => undefined);
      await unlink(/* turbopackIgnore: true */ file).catch(() => undefined);
    }
  }
  return file;
}

/** Sans ordre, pas d'accusé à attendre : le message part après la suppression. Un échec ne la défait pas ; l'adresse s'oublie à sept jours. */
async function writeNoticeNow(pool: Pool, env: Env, statusHash: string): Promise<void> {
  const client = await pool.connect();
  let written: string | null = null;
  try {
    await client.query("BEGIN");
    written = await writeNotice(client, env, statusHash, ERASED_WITHOUT_REQUESTS);
    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK").catch(() => undefined);
    if (written) await unlink(/* turbopackIgnore: true */ written).catch(() => undefined);
    console.error("[site-accounts] ACCOUNT_ERASURE_NOTICE_DEFERRED");
  } finally { client.release(); }
}

/** L'accusé de la Factory pour un ordre. Le même accusé renvoyé est accepté de nouveau ; un autre accusé pour un ordre fermé est refusé. */
export async function recordErasureAck(pool: Pool, env: Env, document: unknown): Promise<AckOutcome> {
  if (typeof document !== "object" || document === null || Array.isArray(document) || typeof (document as Record<string, unknown>)["order_id"] !== "string") return { status: 400, code: "ACK_MALFORMED" };
  const ack = document as Record<string, unknown>;
  const client = await pool.connect();
  let written: string | null = null;
  try {
    await client.query("BEGIN");
    const found = await client.query<{ request_refs: string[]; status_hash: string; ack: Record<string, unknown> | null }>(
      "SELECT request_refs, status_hash, ack FROM site_account_erasure WHERE order_id=$1 FOR UPDATE", [ack["order_id"]]);
    const order = found.rows[0];
    if (!order) { await client.query("ROLLBACK"); return { status: 404, code: "NOT_FOUND" }; }
    // Les accusés d'un même effacement passent un par un : le dernier voit les autres fermés et écrit le message.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`account-erasure:${order.status_hash}`]);
    const check = validateErasureAck(ack, { order_id: ack["order_id"] as string, request_refs: order.request_refs });
    if (check.verdict !== "ACCEPTED") { await client.query("ROLLBACK"); return { status: 422, code: check.verdict }; }
    if (order.ack !== null) {
      await client.query("ROLLBACK");
      return canonical(order.ack) === canonical(ack) ? { status: 200, accepted: true } : { status: 409, code: "ACK_CONFLICT" };
    }
    await client.query("UPDATE site_account_erasure SET ack=$2::jsonb, acked_at=now() WHERE order_id=$1", [ack["order_id"], JSON.stringify(ack)]);
    written = await writeNotice(client, env, order.status_hash);
    await client.query("COMMIT");
    written = null;
    return { status: 200, accepted: true };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (written) await unlink(/* turbopackIgnore: true */ written).catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

