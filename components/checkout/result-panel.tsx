"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { codeMessage, reportCodes } from "@/components/site/codes";
import { ReceiptDetails } from "@/components/checkout/receipt-details";
import { money } from "@/components/site/format";
import type { Outcome } from "@/components/checkout/submit";

/**
 * Écran de résultat. `received` : référence + lien de consultation (référence + code d'accès) affiché UNE SEULE FOIS
 * — le code n'est conservé nulle part par le site, ni dans le panier ni dans le stockage du navigateur. Le lien
 * place le code après `#` : il n'est jamais transmis au serveur dans l'adresse de la page.
 */
export function ResultPanel({ outcome, onRetry, cartKept = false, cartOrderable = true }: { outcome: Outcome; onRetry?: () => void; cartKept?: boolean; cartOrderable?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => heading.current?.focus(), [outcome]);
  useEffect(() => {
    if (outcome.kind === "network") reportCodes("checkout-result", ["NETWORK"]);
    else if (outcome.kind === "refused") reportCodes("checkout-result", outcome.codes);
  }, [outcome]);

  if (outcome.kind === "received") {
    const message = outcome.objectKind === "message";
    const quote = outcome.objectKind === "quote_request" || message;
    // Même règle que le panier (décision EC, 13/12) : une ligne chiffrée dont la base n'est pas déclarée HT → ni TVA ni TTC affichés (calcul serveur : DF-0580).
    const unqualified = (outcome.receipt?.lines ?? []).some((l) => l.priced !== false && !!l.unit_amount && l.tax_basis_or_status !== "HT");
    const link = outcome.token ? `${window.location.origin}/recu#ref=${encodeURIComponent(outcome.ref)}&code=${encodeURIComponent(outcome.token)}` : null;
    return (
      <section aria-labelledby="res-h" className="min-w-0 rounded-[14px] border-2 border-positive bg-white p-5" data-testid="result-received">
        <h2 id="res-h" ref={heading} tabIndex={-1} className="text-xl font-semibold">
          {message ? "Message reçu" : quote ? "Demande de devis reçue" : "Commande reçue"}
        </h2>
        <p className="mt-2">
          Référence : <span className="break-all font-mono font-semibold" data-testid="receipt-ref">{outcome.ref}</span>
        </p>
        {outcome.number && <p className="mt-1">Numéro : <span className="font-mono font-semibold" data-testid="receipt-number">{outcome.number}</span></p>}
        {outcome.amounts && unqualified && (
          <div className="mt-1 text-sm" data-testid="receipt-amounts-unqualified">
            {outcome.receipt?.total_amount && <p>Total des lignes {money(outcome.receipt.total_amount)} (base non précisée){outcome.amounts.excludes_quote_lines ? " (hors lignes sur devis)" : ""}</p>}
            <p className="text-ink-2">Certains prix ne précisent pas s&apos;ils sont hors taxes : la TVA et le total toutes taxes comprises ne sont pas affichés ici. Ils vous seront confirmés.</p>
          </div>
        )}
        {outcome.amounts && !unqualified && (
          <p className="mt-1 text-sm" data-testid="receipt-amounts">
            Total hors taxes {money(outcome.amounts.total_ht)} · TVA {money(outcome.amounts.total_tva)} · <strong>Total toutes taxes comprises {money(outcome.amounts.total_ttc)}</strong>
            {outcome.amounts.excludes_quote_lines ? " (hors lignes sur devis)" : ""}
          </p>
        )}
        {outcome.delivery && outcome.delivery.option === "rendez_vous" && <p className="mt-1 text-sm" data-testid="receipt-delivery">{outcome.delivery.label} : {money(outcome.delivery.amount_ht)} HT.</p>}
        <p className="mt-1 text-sm text-ink-2">
          {message ? "Votre message est enregistré ; nous vous répondons rapidement."
            : quote
            ? "Votre demande est enregistrée ; nous vous répondons rapidement."
            : "Commande enregistrée ; nous vous recontactons pour la confirmer."}
          {outcome.replay ? " (Demande déjà reçue : même référence, rien n'a été enregistré deux fois.)" : ""}
        </p>
        {outcome.payment && (
          <div className="mt-3 rounded-[9px] border border-line bg-surface p-3" data-testid="receipt-payment">
            <p className="text-sm font-semibold">Pour régler votre commande</p>
            <p className="mt-1 whitespace-pre-line text-sm text-ink-2">{outcome.payment.instructions}</p>
          </div>
        )}
        {outcome.receipt && !message && <div className="mt-4"><ReceiptDetails receipt={outcome.receipt} isOrder={!quote} hideTotal={outcome.amounts !== null} /></div>}
        <p className="mt-3 text-sm text-ink-2">Pour retrouver ce reçu, ouvrez la page <Link href="/recu" className="inline-flex min-h-11 items-center underline">Consulter un reçu</Link> et saisissez sa référence et son code d’accès. Conservez-les maintenant.</p>
        {link ? (
          <div className="mt-4 rounded-[9px] border border-caution p-3">
            <p className="text-sm">Code d’accès : <span className="break-all font-mono font-semibold" data-testid="receipt-code">{outcome.token}</span></p>
            <p className="mt-2 text-sm font-semibold">Lien de consultation — conservez-le maintenant, il ne sera plus affiché</p>
            <p className="mt-1 break-all font-mono text-xs" data-testid="receipt-link">{link}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
                className="h-[44px] rounded-[9px] border border-line-strong bg-white px-4 font-medium hover:bg-surface"
              >
                Copier le lien
              </button>
              <a href={link} className="inline-flex h-[44px] items-center rounded-[9px] px-3 underline">Consulter le reçu</a>
            </div>
            <p aria-live="polite" className="mt-1 text-xs text-positive">{copied ? "Lien copié." : ""}</p>
          </div>
        ) : (
          <p className="mt-3 text-sm text-ink-2">Le code d&apos;accès n&apos;est remis qu&apos;au premier envoi : utilisez le code ou le lien conservé à ce moment-là. Si la première réponse a été perdue, ce code ne peut pas être récupéré ici.</p>
        )}
        {quote && cartKept && (
          <div className="mt-4 rounded-[9px] border border-line p-3" data-testid="cart-kept">
            <p className="text-sm font-semibold">Votre panier est conservé</p>
            <p className="mt-1 text-sm text-ink-2">
              {cartOrderable
                ? <>Cette demande de devis n&apos;est pas une commande. Vous pouvez commander ces mêmes articles avec ce panier : les prix seront vérifiés de nouveau au moment de l&apos;envoi.
              La commande ne remplace pas votre demande de devis.</>
                : <>Cette demande de devis n&apos;est pas une commande. Certains articles de ce panier se commandent sur devis : ils ne peuvent pas être commandés en ligne.</>}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {cartOrderable && <Link href="/commande" className="inline-flex min-h-[44px] items-center rounded-[9px] bg-brand hover:bg-brand-dark px-4 py-2 font-medium text-white" data-testid="order-with-this-cart">Commander avec ce panier</Link>}
              <Link href="/panier" className="inline-flex h-[44px] items-center rounded-[9px] border border-line-strong px-4 font-medium hover:bg-surface">Revoir le panier</Link>
            </div>
          </div>
        )}
        <Link href="/" className={`mt-4 inline-flex h-[44px] items-center rounded-[9px] px-4 font-medium ${quote && cartKept ? "border border-line-strong hover:bg-surface" : "bg-brand text-white hover:bg-brand-dark"}`}>Retour au catalogue</Link>
      </section>
    );
  }
  if (outcome.kind === "accepted_not_durable") {
    return (
      <section aria-labelledby="res-h" role="alert" className="rounded-[14px] border-2 border-caution bg-white p-5" data-testid="result-not-durable">
        <h2 id="res-h" ref={heading} tabIndex={-1} className="text-lg font-semibold">Demande validée mais NON enregistrée</h2>
        <p className="mt-1 text-sm text-ink-2">Votre demande n&apos;a pas été enregistrée. Réessayez ultérieurement.</p>
      </section>
    );
  }
  const codes = outcome.kind === "network" ? ["NETWORK"] : outcome.codes;
  return (
    <section aria-labelledby="res-h" role="alert" className="rounded-[14px] border-2 border-signal bg-white p-5" data-testid="result-refused">
      <h2 id="res-h" ref={heading} tabIndex={-1} className="text-lg font-semibold">
        {outcome.kind === "network" ? "Envoi incertain" : "Envoi refusé — rien n'a été enregistré"}
      </h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" data-testid="refusal-codes" data-codes={codes.join(" ")}>
        {codes.map((c) => <li key={c} data-code={c}>{codeMessage(c)}</li>)}
      </ul>
      {outcome.kind === "refused" && Object.entries(outcome.superseded).map(([old, canon]) => (
        <p key={old} className="mt-1 text-sm">
          {old} est remplacée par <Link href={`/article/${canon}`} className="font-mono underline">{canon}</Link>.
        </p>
      ))}
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-3 h-[44px] rounded-[9px] border border-ink bg-white px-4 font-medium hover:bg-surface">
          {outcome.kind === "network" ? "Réessayer à l'identique" : "Revoir et réessayer"}
        </button>
      )}
    </section>
  );
}
