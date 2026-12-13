import type { Metadata } from "next";
import { CheckoutFlow } from "@/components/checkout/checkout-flow";
import { accountBookEnabled } from "@/lib/site-accounts/book";
import { ClosedNotice, onlineRequestClosed } from "@/components/checkout/closed-notice";
import { MaintenanceClosed } from "@/components/layout/maintenance-banner";
import { getShopSettings } from "@/lib/site-shop/source";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import "@/components/checkout/transaction.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Commande" };

export default async function OrderPage() {
  const { maintenance } = await getShopSettings();
  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Accueil", href: "/" }, { label: "Panier", href: "/panier" }, { label: "Commande" }]} />
      <h1 className="text-2xl font-semibold">Passer commande</h1>
      <div className="tx">
        {maintenance.active ? <MaintenanceClosed message={maintenance.message} /> : onlineRequestClosed() ? <ClosedNotice /> : <CheckoutFlow mode="order" book={accountBookEnabled()} />}
      </div>
    </div>
  );
}
