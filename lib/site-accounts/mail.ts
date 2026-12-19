import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, open, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { Pool, PoolClient } from "pg";
import { ackMailMode, privateAckDirectory } from "../site-ack-mail/config";
import { accountConfig, LINK_SECONDS, type Env } from "./config";
import { accountText, currentAccountTexts } from "./texts";
export const tokenHash = (token: string): string => createHash("sha256").update(token).digest("hex");
export const verificationIdentifier = (token: string): string => createHash("sha256").update(`reset-password:${token}`).digest("base64url");
/** Fichier d'essai d'un message : écrit à côté puis renommé, il n'apparaît qu'entier ; en échec, rien ne reste (il porte une adresse). */
export async function writeWholeFile(file: string, content: string): Promise<void> {
  const temporary = `${file}.tmp`;
  try {
    const handle = await open(/* turbopackIgnore: true */ temporary, "wx", 0o600);
    try { await handle.writeFile(content); await handle.sync(); } finally { await handle.close(); }
    await rename(/* turbopackIgnore: true */ temporary, file);
  } catch (error) {
    await unlink(/* turbopackIgnore: true */ temporary).catch(() => undefined);
    throw error;
  }
}
type User = { id: string; email: string };
type Kind = "confirm" | "reset" | "two_factor_changed" | "inactivity_notice";
/** Message au texte déjà composé (sans lien à jeton), et ce qui doit s'écrire dans la même transaction que lui. */
type Prepared = { text: { subject: string; body: string }; inTransaction: (client: PoolClient) => Promise<void> };
/** Génération au moment où le message est écrit, jamais dans une file à expédier plus tard. */
export async function accountMail(pool: Pool, env: Env, user: User, kind: Kind, resetToken?: string, prepared?: Prepared): Promise<void> {
  const mode = ackMailMode(env);
  const directory = mode === "fichier" ? privateAckDirectory(env.SITE_ACK_MAIL_DIR) : null;
  const client = await pool.connect();
  let file: string | undefined;
  try {
    // Cercle C, étape 7 : les textes déjà lus par la façade pour ce geste (site_commerce.v2 actif), sinon ceux du site.
    const commerce = await currentAccountTexts(client);
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`account-mail:${user.id}:${kind}`]);
    const id = randomUUID();
    const created = new Date();
    const expires = new Date(created.getTime() + LINK_SECONDS * 1000);
    const token = kind === "two_factor_changed" || kind === "inactivity_notice" ? null : resetToken ?? randomBytes(32).toString("base64url");
    const link = token ? `${accountConfig(env).origin}/compte/${kind === "confirm" ? "confirmation" : "nouveau-mot-de-passe"}#token=${encodeURIComponent(token)}` : null;
    const { subject, body } = prepared?.text ?? accountText(commerce, kind as Exclude<Kind, "inactivity_notice">, link);
    if (token) {
      // L'ancienne preuve BetterAuth de récupération est supprimée, en plus du remplacement du lien public.
      const old = await client.query("DELETE FROM site_account_link WHERE user_id=$1 AND purpose=$2 RETURNING verification_identifier", [user.id, kind]);
      for (const row of old.rows) if (row.verification_identifier) await client.query("DELETE FROM site_account_verification WHERE identifier=$1", [row.verification_identifier]);
      const identifier = kind === "reset" ? verificationIdentifier(token) : null;
      if (identifier) await client.query('UPDATE site_account_verification SET "expiresAt"=$2 WHERE identifier=$1', [identifier, expires]);
      await client.query("INSERT INTO site_account_link(token_hash,user_id,purpose,expires_at,verification_identifier) VALUES($1,$2,$3,$4,$5)", [tokenHash(token), user.id, kind, expires, identifier]);
    }
    await client.query("INSERT INTO site_account_mail(id,user_id,kind,mode,recipient,subject,body,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [id, user.id, kind, mode, user.email, subject, body, created]);
    if (directory) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      privateAckDirectory(directory);
      // Tout contenu contrôlable est encodé ; aucun en-tête n'est interpolé depuis la saisie.
      const mime = `From: compte@example.invalid\r\nTo: undisclosed-recipients:;\r\nSubject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=\r\nDate: ${created.toUTCString()}\r\nMessage-ID: <${id}@example.invalid>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(`Destinataire d'essai : ${user.email}\n\n${body}`).toString("base64").match(/.{1,76}/g)!.join("\r\n")}\r\n`;
      const target = join(directory, `compte-${id}.eml`);
      await writeWholeFile(target, mime);
      file = target;
      await client.query("UPDATE site_account_mail SET file_written_at=$2 WHERE id=$1", [id, new Date()]);
    }
    await prepared?.inTransaction(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    if (file) await unlink(file).catch(() => undefined);
    throw error;
  } finally { client.release(); }
}
