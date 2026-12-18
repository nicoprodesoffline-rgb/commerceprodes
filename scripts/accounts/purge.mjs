#!/usr/bin/env node
// Purge des comptes. Comptes CONFIRMÉS inactifs : le site n'a aucun envoi réel de préavis et ce script ne passe aucun transport, donc rien n'est écrit
// ni effacé pour eux, même avec `--apply`. Inscriptions JAMAIS confirmées depuis 30 jours : effacées avec `--apply` (aucun préavis, aucun transport). L'effacement s'ouvrira le jour où un envoi réel existera et sera branché ici, sous GO.
//   npm run accounts:purge               (essai à blanc)
//   npm run accounts:purge -- --apply
// Variables lues dans l'environnement : SITE_DATABASE_URL et les réglages des comptes. Aucune planification.
import { createRequire } from "node:module";
import pg from "pg";
import { siteDatabaseName } from "../db/migrate.mjs";

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
if (args.some((a) => a !== "--apply" && a !== "--dry-run") || (args.includes("--apply") && args.includes("--dry-run"))) {
  console.error("usage : accounts:purge [--dry-run | --apply]");
  process.exit(2);
}
const url = process.env.SITE_DATABASE_URL;
if (!url) { console.error("SITE_DATABASE_URL manquant"); process.exit(2); }
siteDatabaseName(url);
const { purgeInactiveAccounts } = require("../../.accounts-build/lib/site-accounts/purge.js");
const pool = new pg.Pool({ connectionString: url, max: 4 });
try {
  const report = await purgeInactiveAccounts(pool, process.env, { now: new Date(), apply: args.includes("--apply") });
  console.log(`purge des comptes inactifs : ${report.state}`);
  if (report.state === "sans_envoi_reel") console.log("aucun envoi réel de préavis n'existe : pour les comptes confirmés, rien n’est écrit ni effacé");
  for (const [label, ids] of [["préavis", report.warned], ["à effacer ou effacés", report.purged], ["préavis annulés", report.cancelled], ["en attente", report.waiting], ["en échec", report.failed], ["jamais confirmés (30 jours)", report.unconfirmed]]) {
    console.log(`${label} : ${ids.length}${ids.length ? ` (${ids.join(", ")})` : ""}`);
  }
  if (report.failed.length) process.exitCode = 1;
} finally {
  await pool.end();
}
