import type { CommerceDocument } from "../site-commerce/document";

/**
 * Cercle C, étape 7 (docs/site_commerce_v2.md) : l'objet et le texte d'un message du compte. Avec un document `site_commerce.v2` actif,
 * ceux réglés dans la Factory, la marque `{lien}` remplacée par le lien fabriqué à l'écriture ; sinon (aucun document, document v1)
 * les textes du site. La deuxième preuve modifiée n'est pas dans le document : toujours le texte du site.
 */
export type MailKind = "confirm" | "reset" | "two_factor_changed";
const LINK_MARK = "{lien}";
const LINK_FOOTER = "\n\nCe lien est utilisable une seule fois pendant 15 minutes à partir de l'écriture de ce message. Un nouveau lien remplace le précédent. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.";

export const BUILTIN: Record<MailKind, { subject: string; body: string }> = {
  confirm: { subject: "Confirmez votre compte PRODES", body: `Confirmez votre adresse e-mail en ouvrant ce lien puis en validant le formulaire :\n${LINK_MARK}${LINK_FOOTER}` },
  reset: { subject: "Retrouvez votre accès PRODES", body: `Choisissez un nouveau mot de passe en ouvrant ce lien puis en validant le formulaire :\n${LINK_MARK}${LINK_FOOTER}` },
  two_factor_changed: { subject: "Deuxième preuve de connexion modifiée", body: "La deuxième preuve de connexion de votre compte a été modifiée. Si vous n'êtes pas à l'origine de ce geste, retrouvez votre accès et contactez PRODES." },
};

export function accountText(document: Pick<CommerceDocument, "contract_version" | "account_messages"> | null, kind: MailKind, link: string | null): { subject: string; body: string } {
  const set = kind !== "two_factor_changed" && document?.contract_version === "site_commerce.v2" ? document.account_messages?.[kind] : undefined;
  const chosen = set ?? BUILTIN[kind];
  // split/join : le lien est recopié tel quel, sans les motifs spéciaux de String.replace.
  return { subject: chosen.subject, body: link === null ? chosen.body : chosen.body.split(LINK_MARK).join(link) };
}
