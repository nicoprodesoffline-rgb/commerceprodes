import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { accountsEnabled } from "@/lib/site-accounts/config";
import { AccountPanel } from "@/components/account/account-panel";
import { AccountRequests } from "@/components/account/account-requests";
import { accountRequestsEnabled } from "@/lib/site-accounts/requests";
import { AccountBook } from "@/components/account/account-book";
import { accountBookEnabled } from "@/lib/site-accounts/book";
import { erasureEnabled } from "@/lib/site-accounts/erasure";
import { AccountErasureStatus } from "@/components/account/account-erasure";
export const metadata: Metadata = { title: "Votre compte", robots: { index: false, follow: false } };
const PAGES = new Set(["", "connexion", "inscription", "acces-perdu", "confirmation", "nouveau-mot-de-passe"]);
export default async function AccountPage({ params }: { params: Promise<{ page?: string[] }> }) {
  if (!accountsEnabled()) notFound();
  const page = ((await params).page ?? []).join("/");
  if (page === "carnet") return <AccountBook enabled={accountBookEnabled()} />;
  // Cercle C, PR 8 : le suivi de l'effacement se lit par son lien privé, même quand le compte n'existe plus.
  if (page === "effacement") return <AccountErasureStatus />;
  if (page === "demandes") return <AccountRequests enabled={accountRequestsEnabled()} />;
  const mine = /^demandes\/([A-Za-z0-9][A-Za-z0-9._:-]{0,63})$/.exec(page);
  if (mine) return <AccountRequests enabled={accountRequestsEnabled()} reference={mine[1]} />;
  if (!PAGES.has(page)) notFound();
  const siteKey = process.env.SITE_TURNSTILE_SITE_KEY && process.env.SITE_TURNSTILE_SECRET_KEY ? process.env.SITE_TURNSTILE_SITE_KEY : "";
  return <AccountPanel page={page} requests={accountRequestsEnabled()} book={accountBookEnabled()} erasure={erasureEnabled()} siteKey={siteKey} nonce={(await headers()).get("x-nonce") ?? undefined} />;
}
