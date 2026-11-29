import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { Pool } from "pg";
import { ackMailMode, privateAckDirectory } from "../site-ack-mail/config";
import { accountConfig, LINK_SECONDS, type Env } from "./config";
export const tokenHash = (token: string): string => createHash("sha256").update(token).digest("hex");
export const verificationIdentifier = (token: string): string => createHash("sha256").update(`reset-password:${token}`).digest("base64url");
type User = { id: string; email: string };
type Kind = "confirm" | "reset" | "two_factor_changed";
/** Génération au moment où le message est écrit, jamais dans une file à expédier plus tard. */
export async function accountMail(pool: Pool, env: Env, user: User, kind: Kind, resetToken?: string): Promise<void> {
  const mode = ackMailMode(env);
  const directory = mode === "fichier" ? privateAckDirectory(env.SITE_ACK_MAIL_DIR) : null;
  const client = await pool.connect();
  let file: string | undefined;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`account-mail:${user.id}:${kind}`]);
    const id = randomUUID();
    const created = new Date();
    const expires = new Date(created.getTime() + LINK_SECONDS * 1000);
    const token = kind === "two_factor_changed" ? null : resetToken ?? randomBytes(32).toString("base64url");
    const subject = kind === "confirm" ? "Confirmez votre compte PRODES" : kind === "reset" ? "Retrouvez votre accès PRODES" : "Deuxième preuve de connexion modifiée";
    const body = token ? `${kind === "confirm" ? "Confirmez votre adresse e-mail" : "Choisissez un nouveau mot de passe"} en ouvrant ce lien puis en validant le formulaire :\n${accountConfig(env).origin}/compte/${kind === "confirm" ? "confirmation" : "nouveau-mot-de-passe"}#token=${encodeURIComponent(token)}\n\nCe lien est utilisable une seule fois pendant 15 minutes à partir de l'écriture de ce message. Un nouveau lien remplace le précédent. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.` : "La deuxième preuve de connexion de votre compte a été modifiée. Si vous n'êtes pas à l'origine de ce geste, retrouvez votre accès et contactez PRODES.";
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
      file = join(directory, `compte-${id}.eml`);
      const handle = await open(/* turbopackIgnore: true */ file, "wx", 0o600);
      try {
        // Tout contenu contrôlable est encodé ; aucun en-tête n'est interpolé depuis la saisie.
        const mime = `From: compte@example.invalid\r\nTo: undisclosed-recipients:;\r\nSubject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=\r\nDate: ${created.toUTCString()}\r\nMessage-ID: <${id}@example.invalid>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(`Destinataire d'essai : ${user.email}\n\n${body}`).toString("base64").match(/.{1,76}/g)!.join("\r\n")}\r\n`;
        await handle.writeFile(mime); await handle.sync();
      } finally { await handle.close(); }
      await client.query("UPDATE site_account_mail SET file_written_at=$2 WHERE id=$1", [id, new Date()]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    if (file) await unlink(file).catch(() => undefined);
    throw error;
  } finally { client.release(); }
}
