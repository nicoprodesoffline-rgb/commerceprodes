"use client";

import { useCart } from "@/components/cart/cart-provider";
import { deviceKeptSentence } from "@/lib/site-accounts/cart-sync";

/**
 * Cercle C, PR 5 : ce que le client doit savoir de la sauvegarde de son panier de compte. Rien n'est affiché quand aucun compte n'est relié à cet appareil.
 * Deux paniers différents (celui du compte, celui de cet appareil) ne sont jamais fusionnés sans son choix ; les prix ne sont jamais enregistrés : ils sont
 * recalculés à l'affichage, et un changement de prix ou un article retiré est annoncé par les messages habituels du panier.
 */
export function AccountCartNotice() {
  const { accountSync, resolveConflict, dismissAccountNotice, retryAccountCart } = useCart();
  const BTN = "min-h-11 rounded-[9px] border border-ink bg-white px-4 font-medium hover:bg-surface";
  if (accountSync.status === "conflict") {
    return (
      <div role="alertdialog" aria-labelledby="account-cart-conflict" className="rounded-[14px] border-2 border-caution bg-white p-4" data-testid="account-cart-conflict">
        <p id="account-cart-conflict" className="font-semibold">Deux paniers différents</p>
        <p className="mt-1 text-sm text-ink-2">
          Votre compte garde un panier de {accountSync.account.lines} ligne{accountSync.account.lines > 1 ? "s" : ""}, et cet appareil en a un de {accountSync.device.lines}. Choisissez celui que vous voulez retrouver.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className={BTN} onClick={() => resolveConflict("account")}>Garder celui du compte</button>
          <button type="button" className={BTN} onClick={() => resolveConflict("device")}>Garder celui de cet appareil</button>
          <button type="button" className={`${BTN} disabled:cursor-not-allowed disabled:opacity-50`} disabled={!accountSync.canMerge} onClick={() => resolveConflict("merge")}>Réunir les deux</button>
        </div>
        {!accountSync.canMerge && <p className="mt-2 text-sm text-ink-2">Trop d’articles pour les réunir : gardez l’un des deux paniers.</p>}
        <p className="mt-2 text-xs text-ink-3">« Réunir » garde chaque article une fois, avec la plus grande quantité ; les prix sont revérifiés.</p>
      </div>
    );
  }
  if (accountSync.status === "unavailable") {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border-2 border-caution bg-white p-4 text-sm" data-testid="account-cart-unavailable">
        <p>
          <span className="font-semibold">{accountSync.notice}</span>{" "}
          {[accountSync.retrying ? "Nouvelle tentative en cours." : "", deviceKeptSentence(accountSync.deviceLines)].filter(Boolean).join(" ")}
        </p>
        <button type="button" className={BTN} disabled={accountSync.retrying} onClick={retryAccountCart}>Réessayer</button>
      </div>
    );
  }
  if (!accountSync.notice) return null;
  return (
    <div role={accountSync.status === "error" ? "alert" : "status"} className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-surface p-4 text-sm" data-testid="account-cart-notice">
      <p>{accountSync.notice}</p>
      <button type="button" className={BTN} onClick={dismissAccountNotice}>Compris</button>
    </div>
  );
}
