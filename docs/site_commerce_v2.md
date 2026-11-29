# Contrat `site_commerce.v2` — les réglages de vente et les textes des messages du compte

> Écrit le 29/11/2026 par eb, décision d'EC du 29/11 (cercle C, étape 7 : publication au site des textes réglés dans la Factory).
> Copie à l'octet des deux côtés : Factory `docs/contracts/site_commerce_v2.md`, site `docs/site_commerce_v2.md` ; même jeu d'essai,
> Factory `docs/contracts/site_commerce_v2/`, site `lib/site-commerce/fixtures/site_commerce_v2/`, avec la liste de leurs empreintes
> `SHA256SUMS`, identique des deux côtés et vérifiée par un test de chaque dépôt.

## 1. Ce qui change par rapport à `site_commerce.v1`

Tout `site_commerce.v1` (`site_commerce_v1.md`) reste en vigueur, sauf les quatre points ci-dessous. Les contrats gelés C0 et contenu v2 ne
changent pas.

1. `contract_version` vaut `"site_commerce.v2"`.
2. Le document porte une clé de plus, `account_messages`, obligatoire en v2 et refusée en v1 (`unknown_key`) : l'ensemble de clés reste exact
   dans chaque version.
3. `payload_sha256 = digest("prodes.site_commerce.v2", document sans payload_sha256)`.
4. L'accusé du site reprend la version du document reçu : `contract_version` vaut `"site_commerce.v2"` pour un document v2. Sa forme, son
   domaine de signature (`prodes.site.transport.commerce_ack.v1`), la route et la signature de la requête ne changent pas.

## 2. La clé `account_messages`

```text
account_messages:{ confirm:{subject, body}, reset:{subject, body}, erased:{subject, body} }
```

- `confirm` : confirmation de l'adresse du compte ; `reset` : accès perdu ; `erased` : effacement du compte effectué.
- Ensemble de clés exact, à chaque niveau (`account_messages` sinon).
- Textes : comme les accusés de v1 (NFC, sans caractère de contrôle, `\n` permis dans `body` seulement ; objet ≤ 200, corps ≤ 4 000).
- Une seule marque, `{lien}`, remplacée par le site par le lien qu'il fabrique en écrivant le message. Elle est exigée dans le corps de
  `confirm` et de `reset` (`account_messages.link_missing` sinon). Toute autre marque, et `{lien}` ailleurs que dans ces deux corps, est
  refusée (`account_messages.placeholder`).

## 3. Les deux versions côte à côte

- Le site accepte un document v1 ou v2. La séquence, le rejeu et la collision se jugent comme en v1, quelle que soit la version du document
  servi auparavant.
- Avec un document v1 actif, ou sans document, le site écrit les messages du compte avec ses propres textes, ceux d'avant ce contrat.
- La Factory n'envoie que des documents v2.
- **Ordre de déploiement : le site d'abord.** Une Factory qui envoie v2 à un site qui ne connaît que v1 reçoit `SCHEMA_UNSUPPORTED` :
  les réglages de vente restent ceux déjà servis, et l'écran les dit refusés, jusqu'au déploiement du site.

## 4. Jeu d'essai (`site_commerce_v2/`)

Joué tel quel par la Factory (Python) et le site (TypeScript), même forme que celui de v1 : un document v2 valide ; v2 sans
`account_messages` ; v1 qui porte `account_messages` ; un type de message en trop ; `{lien}` absent d'une confirmation ; `{lien}` dans
l'effacement ; une autre marque dans un objet ; une empreinte calculée dans le domaine v1. Le jeu de v1 reste joué tel quel.

## 5. Ce que ce contrat ne prouve pas

Il ne prouve ni l'envoi des messages du compte, ni leur délivrabilité. Aucun message ne part tant que l'envoi (cercle B) et l'ouverture des
comptes (cercle C) ne sont pas validés. L'effacement effectué n'est pas encore écrit par le site : son texte voyage, sans usage, jusqu'à la
PR 8 du cercle C.
