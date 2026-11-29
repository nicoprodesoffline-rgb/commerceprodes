import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { accountsEnabled } from "@/lib/site-accounts/config";
import { AccountPanel } from "@/components/account/account-panel";
export const metadata: Metadata = { title: "Votre compte", robots: { index: false, follow: false } };
const PAGES = new Set(["", "connexion", "inscription", "acces-perdu", "confirmation", "nouveau-mot-de-passe"]);
export default async function AccountPage({ params }: { params: Promise<{ page?: string[] }> }) {
  if (!accountsEnabled()) notFound();
  const page = ((await params).page ?? []).join("/");
  if (!PAGES.has(page)) notFound();
  const siteKey = process.env.SITE_TURNSTILE_SITE_KEY && process.env.SITE_TURNSTILE_SECRET_KEY ? process.env.SITE_TURNSTILE_SITE_KEY : "";
  return <AccountPanel page={page} siteKey={siteKey} nonce={(await headers()).get("x-nonce") ?? undefined} />;
}
