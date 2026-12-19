/**
 * Contrôle de configuration au démarrage du serveur (revue A2, F-05) : avertit si `SITE_NOW_UTC`
 * est ignoré en production et signale une configuration d'horloge invalide (les requêtes
 * répondront alors 503 `CONFIG_INVALID`).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { enforceAckMailStartup } = await import("@/lib/site-ack-mail/config");
  if (!enforceAckMailStartup()) return;
  const { removeInterruptedMail } = await import("@/lib/site-ack-mail/file");
  await removeInterruptedMail().then(
    (n) => { if (n > 0) console.warn(`[site-mail] ${n} fichier(s) d'essai inachevé(s) supprimé(s) au démarrage`); },
    (error: unknown) => console.warn(`[site-mail] AVERTISSEMENT : nettoyage des fichiers inachevés impossible (${(error as NodeJS.ErrnoException).code ?? "erreur"})`),
  );
  const { originWarning } = await import("@/lib/seo/seo");
  const origin = originWarning(process.env.SITE_PUBLIC_ORIGIN);
  if (origin !== null) console.warn(`[site-seo] AVERTISSEMENT : ${origin}`);
  const { clockConfig, ConfigInvalid } = await import("@/lib/site-catalog/clock");
  try {
    const c = clockConfig();
    if (c.ignoredInProduction) {
      console.warn("[site-clock] AVERTISSEMENT : SITE_NOW_UTC est défini mais IGNORÉ (SITE_ENV=production) — horloge serveur utilisée");
    } else if (c.forced !== null) {
      console.warn(`[site-clock] instant figé par SITE_NOW_UTC=${c.forced} (SITE_ENV=${process.env.SITE_ENV ?? "absent"})`);
    }
  } catch (error) {
    if (error instanceof ConfigInvalid) console.error(`[site-clock] CONFIGURATION INVALIDE : ${error.reason} — ${error.message}`);
    else throw error;
  }
}
