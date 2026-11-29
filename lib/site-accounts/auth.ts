import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins/two-factor";
import type { Pool } from "pg";
import { accountConfig, LINK_SECONDS, type Env } from "./config";
import { accountMail } from "./mail";
/** Pool pg du site, adaptateur interne de BetterAuth ; aucun ORM ni migration automatique. */
export function createAccountAuth(pool: Pool, env: Env) {
  const config = accountConfig(env);
  return betterAuth({
    appName: "PRODES", baseURL: config.origin, basePath: "/api/compte/interne", secret: config.secret,
    database: pool,
    trustedOrigins: [config.origin],
    logger: { disabled: true }, // La façade ne journalise que des codes, jamais saisie, jeton ni erreur SQL.
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true, requireEmailVerification: true, autoSignIn: false, minPasswordLength: 15, maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: LINK_SECONDS, revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => accountMail(pool, env, user, "reset", token),
      onPasswordReset: async ({ user }) => {
        // Fermer aussi les connexions en attente de deuxième preuve (pas encore des sessions).
        await pool.query("DELETE FROM site_account_verification WHERE value=$1", [user.id]);
      },
    },
    emailVerification: {
      sendOnSignUp: true, sendOnSignIn: false, autoSignInAfterVerification: false, expiresIn: LINK_SECONDS,
      // Le JWT réutilisable de BetterAuth n'est jamais exposé : lien aléatoire atomique dans notre façade.
      sendVerificationEmail: async ({ user }) => accountMail(pool, env, user, "confirm"),
    },
    user: { modelName: "site_account_user", additionalFields: {
      phone: { type: "string", required: true }, customerType: { type: "string", required: true },
      lastLoginAt: { type: "date", required: false, input: false },
    } },
    session: { modelName: "site_account_session", expiresIn: 7 * 86400, updateAge: 86400, cookieCache: { enabled: false },
      additionalFields: { lastSeenAt: { type: "date", required: true, defaultValue: () => new Date(), input: false, returned: false } } },
    account: { modelName: "site_account_credential", accountLinking: { enabled: false } },
    verification: { modelName: "site_account_verification", storeIdentifier: "hashed" },
    advanced: {
      cookiePrefix: "prodes-account", useSecureCookies: config.secure,
      defaultCookieAttributes: { httpOnly: true, secure: config.secure, sameSite: "lax", path: "/" },
      ipAddress: { disableIpTracking: true },
    },
    plugins: [twoFactor({ issuer: "PRODES", schema: { twoFactor: { modelName: "site_account_two_factor" } },
      twoFactorCookieMaxAge: 300, backupCodeOptions: { amount: 10, length: 12, storeBackupCodes: "encrypted" } })],
  });
}
export type AccountAuth = ReturnType<typeof createAccountAuth>;
