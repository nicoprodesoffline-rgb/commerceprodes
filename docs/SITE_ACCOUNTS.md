# Comptes du site — cercle C, PR 2

Livraison locale préparée le 28 novembre 2026, depuis `3bf2db9b`. Aucune activation publique, aucun commit, aucun envoi réel. Ce fichier porte le fonctionnement et le constat de recette de cette PR.

## Fichiers et dépendance

- `db/migrations/028_site_accounts.sql` : cinq tables BetterAuth préfixées `site_account_*`, liens et messages de compte distincts de B-3. Aucune ancienne migration modifiée. Revue humaine requise avant application hors recette.
- `lib/site-accounts/{config,auth,http,mail,service,turnstile}.ts` : configuration fermée par défaut, BetterAuth, façade HTTP, messages et défi serveur.
- `lib/site-ratelimit/accounts.ts` : groupes propres aux comptes, fenêtre par adresse et identité protégée par HMAC avec sel de processus. Réutilise le limiteur existant.
- `app/api/compte/[...action]/route.ts`, `app/compte/page.tsx`, `app/compte/[...page]/page.tsx`, `components/account/` : routes, formulaires, TOTP et secours.
- `components/layout/utility-bar.tsx`, `proxy.ts`, `next.config.ts` : lien conditionnel, fermeture avant routage, CSP du défi, BetterAuth externe au bundle serveur.
- `.env.example`, `package.json`, `package-lock.json`, `tsconfig.accounts.json`, `tests/accounts.test.mjs`, `tests/accounts/` : réglages documentés et recette reproductible.

Seul paquet ajouté : **`better-auth` exactement `1.7.25`**, publié **2026-11-14T17:49:48.199Z**. Source consultée : `npm view better-auth time --json`, entrée `1.7.25`. Le plugin TOTP est inclus dans cette version. `pg@8.23.1` était déjà figé dans le dépôt. Aucun paquet Turnstile ajouté ; ses scripts ne sont pas des dépendances npm versionnables.

## Réglages à poser par l'Owner

Quatre nouvelles variables, toutes vides dans `.env.example` :

| Variable | Rôle |
|---|---|
| `SITE_ACCOUNTS_ENABLED` | Seule la valeur exacte `1` ouvre les routes et affiche le lien. |
| `SITE_ACCOUNTS_SECRET` | Secret aléatoire serveur d'au moins 32 caractères ; protège cookies et secrets TOTP. |
| `SITE_TURNSTILE_SITE_KEY` | Clé publique du défi. |
| `SITE_TURNSTILE_SECRET_KEY` | Clé secrète du contrôle serveur. |

Réutilisés : `SITE_DATABASE_URL`, `SITE_PUBLIC_ORIGIN`, `SITE_ACK_MAIL_MODE`, `SITE_ACK_MAIL_DIR`, `SITE_TRUSTED_PROXY_HOPS`, `SITE_CLIENT_ADDRESS_HEADER`. L'origine publique est obligatoire, HTTPS hors boucle locale ; elle sert aussi d'autorité CSRF et d'hôte attendu du défi. Les deux clés Turnstile absentes éteignent le défi. Décision 8g : une seule clé posée maintient le refus de création de compte, d'accès perdu et de redemande de confirmation jusqu'à la pose des deux clés. Le journal émet une seule fois par processus : « Turnstile : une seule des deux clés est posée ; création de compte et accès perdu refusés jusqu'à ce que les deux soient posées ». Avec les deux clés, les trois gestes exigent un jeton valide avant toute préparation de message. Succès, hôte et action (`signup` pour création et redemande de confirmation, `reset` pour accès perdu) sont vérifiés par appel serveur au service officiel, avec délai maximal de 5 secondes. Refus ou panne : 503 et invitation à réessayer.

Avant tout essai d'ouverture, l'Owner doit relire/appliquer 028 sur le serveur autorisé, poser le secret et l'origine, régler les clés du défi si souhaité, puis choisir le mode de messages. Garder l'interrupteur éteint au public jusqu'à la validation des dépendances B et de l'effacement complet des PR suivantes, conformément au cadrage C. Aucun réglage réel n'a été lu ou posé ici.

## Parcours et garanties vérifiables

Le compte exige nom, e-mail, mot de passe de 15 à 128 caractères, téléphone et catégorie. BetterAuth fournit son hachage scrypt natif, sans substitution. Aucun accès avant confirmation. Les seules routes exposées sont les gestes explicitement listés dans la façade ; les endpoints internes de BetterAuth, changement d'e-mail compris, ne sont pas accessibles.

Les liens durent 15 minutes depuis la fabrication du message. Ils sont transportés dans le fragment, effacé par le navigateur ; un bouton POST explicite consomme la preuve, jamais le GET de l'e-mail. La confirmation utilise un DELETE/UPDATE SQL atomique ; le JWT réutilisable de BetterAuth n'est pas exposé. La récupération utilise la consommation transactionnelle native de BetterAuth, une empreinte de lien et l'invalidation de la preuve antérieure. Un reset concurrent ne réserve pas un client du pool en attendant un autre client du même pool. Le reset révoque toutes les sessions et les défis TOTP en attente. Les tables de preuve ne contiennent que les empreintes ; le message gardé contient nécessairement le lien utilisable et doit rester dans le stockage privé autorisé.

Les cookies sont HttpOnly, SameSite=Lax, sans domaine élargi, Secure hors HTTP local. Aucun jeton de session n'est renvoyé dans le JSON de la façade ni écrit par les composants de compte dans le stockage du navigateur. La lecture de session retourne à la base : pas de cache cookie. Inactivité maximale : un jour ; durée absolue : sept jours. La date `lastLoginAt` est mise à jour après authentification réussie, y compris après seconde preuve. La purge à trois ans reste hors périmètre.

TOTP reste facultatif. L'application se configure par un QR code de l'adresse `otpauth`, fabriqué sur place par le serveur (`uqr`, sans service extérieur), par le lien « Ajouter à mon application » sur un téléphone, ou par saisie de la clé ; son premier code confirme l'activation, et seulement une fois la case « J'ai gardé mes codes de secours » cochée. Dix codes de secours de douze caractères sont fabriqués par le plugin et gardés chiffrés. L'activation confirmée et la désactivation préparent un message de sécurité. Un code de secours consommé ne fonctionne plus.

Inscription, connexion, récupération et nouvelle confirmation ont un délai plancher de 750 ms ; les échecs de connexion sont indistincts et la récupération garde la même réponse pour une adresse absente, présente ou une panne d'écriture du message. Cela réduit les différences mesurées en recette ; ce n'est pas une preuve de temps constant sous toute charge. Les quotas sont identiques indépendamment de l'existence du compte : 20 gestes par minute et adresse (groupe global et groupes de gestes), 5 par dix minutes et identité lorsqu'elle est disponible. La déconnexion reste possible après épuisement des quotas. L'état est par processus, comme l'existant : conserver le déploiement à un seul processus et son frontal de confiance.

Tous les POST exigent JSON et l'origine publique exacte ; `Sec-Fetch-Site` étranger est refusé. Corps limités à 16 Kio. Réponses de compte sans cache, pages sans indexation et sans référent. CSP : ajout du seul domaine `https://challenges.cloudflare.com` pour le défi, sans joker. Le champ piège reste actif avec ou sans défi.

## Panier du compte (PR 5)

- **Interrupteur** « Sauvegarde du panier du compte » : `SITE_ACCOUNT_CART_ENABLED=1`, éteint par défaut ; fermé aussi tant que les comptes le sont. Éteint : la route répond 404 ; seul l'indice de connexion (`HINT_KEY`) est retiré, sans nouvelle requête. La marque propriétaire et le brouillon restent conservés pour que la déconnexion suivante efface encore ce panier.
- **Ordre changé** : la PR 5 est livrée avant les PR 3 (mes demandes) et 4 (carnet), car elle ne lit ni demandes ni carnet : elle n'a besoin que de la session de la PR 2. Ordre technique interne, rien d'ouvert au public.
- **Route** `GET|POST /api/compte/panier` (session obligatoire ; propriétaire pris dans la session). Le POST exige `owner`, le jeton reçu au dernier GET : absent ou mal formé, refus 400 ; différent du propriétaire de la session, refus 409 `{conflict:true, owner_changed:true, ...état courant}`, sans écriture. Le client efface alors son brouillon et sa marque et recommence le contrôle initial. Un panier par compte : clés publiques, axes, quantités et la génération vue ; **aucun prix**, aucune table commune avec les statistiques anonymes.
- **Concurrence** : chaque écriture part d'une révision ; périmée, elle reçoit 409 avec l'état courant et rien n'est écrasé (deux appareils en même temps : un seul gagne).
- **Appareil** : aucune requête tant que personne ne s'est connecté ici. À la connexion, un panier vide prend celui du compte, un compte vide reçoit celui de l'appareil, deux paniers différents demandent le choix du client (garder celui du compte, celui de l'appareil, ou réunir : chaque article une fois, la plus grande quantité, génération la plus ancienne). La réunion est refusée en entier au-delà de 100 lignes distinctes : bouton désactivé et message « Trop d'articles pour les réunir : gardez l'un des deux paniers. ». Ensuite chaque changement est sauvegardé 1,5 s après le dernier geste, uniquement après un contrôle initial réussi pour la connexion courante ; une erreur 429/503 ne donne jamais ce droit. Un brouillon marqué reste masqué tant que son propriétaire n'a pas été vérifié pour cette connexion. Un geste sur ce panier masqué ouvre un nouveau brouillon visiteur, sans reprendre les articles masqués ; le geste est conservé immédiatement, même si une lecture est encore en vol.
- **Onglets et réponses tardives** : avant tout POST de connexion ou de déconnexion, l'ancien indice est invalidé et l'onglet courant est averti (le cookie peut changer avant la lecture du JSON). Chaque connexion réussie écrit ensuite un nouvel identifiant aléatoire dans `HINT_KEY` (une panne d'écriture ne doit pas conserver l'ancien identifiant). Chaque lecture et envoi retient cet identifiant et le propriétaire marqué au départ, et ignore toute réponse (y compris erreur ou JSON tardif) si l'indice ou ce propriétaire a changé ou disparu. La marque retient aussi l'identifiant du GET vérifié : un brouillon B déjà vérifié dans un autre onglet reste éditable sous cette même connexion, sans reprendre un état A encore en mémoire. Cela ne dispense pas cet onglet de son contrôle initial avant un envoi. Un conflit est lié au même identifiant ; au clic, la connexion vérifiée et la marque propriétaire sont également recontrôlées, sans attendre l'événement `storage` ; le changement ou la disparition de cet indice ou du propriétaire dans `MARKER_KEY`, dans un autre onglet, abandonne le conflit, remet la synchronisation à `off` et relance le contrôle si un indice est présent. Une marque seule ne déclenche jamais de contrôle. Au retour du GET, une marque d'un autre propriétaire fait écarter le panier local avant toute décision.
- **Prix et articles** : jamais enregistrés ; l'aperçu les recalcule. La génération vue est restituée avec le panier : « Prix mis à jour » (bandeau habituel) et les codes d'article retiré de l'aperçu s'affichent donc sur un autre appareil comme sur le premier.
- **Déconnexion** : le panier relié à un compte est effacé de l'appareil (session finie : de même) ; le panier d'un visiteur sans compte reste. Le panier d'un autre compte n'est jamais envoyé ni montré.
- **Chargement refusé** (limite de lectures, erreur serveur, réseau) : la page panier n'affiche jamais « vide » à tort. Elle dit « Votre panier n'a pas pu être chargé » (le panier de l'appareil est conservé), relit seule au plus 4 fois en respectant Retry-After (1 s à 2 min ; sans lui 2 s, 5 s, 15 s), puis propose « Réessayer ».
- **Ne fait pas** : relance par e-mail (après B et C), partage entre personnes d'un organisme.

## Messages : aucune expédition

`SITE_ACK_MAIL_MODE` absent ou `garde` écrit immédiatement le message dans `site_account_mail`. `fichier` ajoute un fichier `.eml` privé, mode 0600, sous `SITE_ACK_MAIL_DIR`, avec date et lien fabriqués pour cette écriture. `smtp` est refusé, comme les modes inconnus. Les erreurs sont journalisées par codes fixes, sans e-mail, mot de passe, corps, jeton ni erreur SQL brute. Une panne d'écriture de récupération reste une réponse publique générique pour ne pas révéler l'existence d'un compte ; le journal porte `ACCOUNT_MAIL_PREPARATION_FAILED`.

Ces messages gardés ne forment pas une file à expédier telle quelle après B : un futur envoi devra régénérer un lien frais et sa durée au moment de l'expédition. Aucun transport SMTP n'est implémenté ni appelé.

## Recette du 28 novembre

Les bases sont locales et respectent la garde `^prodes_site_[a-z0-9_]*_test$`. La commande des comptes utilise par défaut `prodes_site_accounts_test` ; les scénarios PostgreSQL et navigateur en dérivent une base neuve `prodes_site_accounts_<suffixe>_test`, supprimée en fin de course. Les suites BC4 utilisent par défaut `prodes_site_bc4_test`. PostgreSQL admin local crée la base avec propriétaire `prodes_site` ; les tests travaillent avec le rôle restreint. Données des nouveaux tests entièrement inventées sous `example.invalid`.

| Item prévu | Statut | Preuve reproductible | Caveat |
|---|---|---|---|
| Comptes et schéma | ✅ vérifié | `npm run test:accounts` : 23 tests, 23 réussis | Inclut contrôles unitaires, schéma BetterAuth réel, PostgreSQL et HTTP Next. |
| Demandes existantes | ✅ vérifié | `npm run test:bc4` : 163/163 ; `npm run test:bc4:http` : 8/8 | Aucun envoi réel. |
| Navigation et variables | ✅ vérifié | `npm run test:nav:unit` : 478/478 | Prérequis C0/C0v2 compilés, aucun changement de leurs sources. |
| Typage et compilation | ✅ vérifié | `npm run typecheck` et `npm run build` : code 0 | Un avertissement Turbopack sur le traçage dynamique du helper B-3 existant `lib/site-ack-mail/config.ts`. |
| Navigateur | ⚠️ partiel | `npm run test:ui` et `node --test tests/accounts/ui.mjs` tentés | Chromium interdit par le sandbox macOS : MachPortRendezvous, Permission denied (1100). Suite existante : 18 tests annulés au hook ; nouveau scénario : échec au lancement. Chrome via l'outil UI : autorisation refusée. Aucune validation visuelle revendiquée. |
| Livraison | ⏸️ différé | Diff local ; aucun commit, push, CI ou déploiement | Revue et intégration à effectuer après validation locale. |

Reproduire les comptes après `npm ci` et `npm run build` :

```sh
npm run test:accounts
```

La compilation des tests est placée dans `.accounts-build/`, ignoré par Git. Le scénario PostgreSQL crée sa base avec un suffixe unique, la migre et la supprime dans ses hooks ; PostgreSQL administrateur local doit être disponible. `tests/accounts/ui.mjs` se lance séparément avec `PLAYWRIGHT_DIR` et `CHROMIUM` déjà installés, hors des restrictions qui empêchent leur lancement ici. Les fichiers de messages et captures de test sont créés dans le dossier temporaire système puis supprimés en fin de scénario. Ne pas reconstruire `.next` pendant une recette HTTP.

Échecs intermédiaires nommés : les premiers tests étaient rouges sur les modules absents ; la première création SQL avec le rôle restreint a été refusée, puis la création a été séparée du rôle d'essai. Le test renforcé a révélé un défi TOTP encore valable après reset ; corrigé puis rejoué. La revue a relevé un quota anonyme partagé, une attente circulaire possible du pool et un oracle de panne mail ; correctifs relus et régressions passées. Le premier essai HTTP BC4 a croisé un rebuild (`BUILD_ID` temporairement absent) ; deuxième course après build : 8/8. La première suite navigation manquait de sorties C0/C0v2 et son test de liens exigeait une route racine explicite ; prérequis compilés et page racine ajoutée, puis 478/478.

Les tests ne prouvent **ni la délivrabilité des e-mails, ni la résistance à une vraie attaque**, ni le fonctionnement du défi Cloudflare avec des clés réelles. Pas de migration appliquée en production, pas de test de charge. La revue séparée est une revue de code, pas une certification.

Ouvert / fermé : bases de recette, serveurs locaux, essais de navigateur et fichiers temporaires fermés/supprimés à la clôture ; seuls les changements destinés à la revue restent dans le worktree fourni, jusqu'à leur intégration. Aucune branche ni copie de travail supplémentaire créée.

## Rubrique « Mes demandes » du compte

- **Ouverture** (cercle C, troisième PR) : `SITE_ACCOUNT_REQUESTS_ENABLED=1`, en plus de `SITE_ACCOUNTS_ENABLED=1`. Sinon, `/compte/demandes` dit que la rubrique est indisponible, et l'API `/api/compte/demandes…` répond 404. Le lien privé de suivi reste inchangé.
- **Rattachement** : une demande de devis ou une commande (numérotée, non effacée) se rattache au compte confirmé dont l'e-mail est celui de son contact, sans tenir compte des majuscules. Le geste se fait à chaque lecture de « Mes demandes » ; une demande faite avant le compte arrive donc après la confirmation. Un compte non confirmé ne rattache rien. Une demande ne se rattache qu'à un compte (table `site_account_request`, migration 029), et le rattachement part avec le compte.
- **Cloisonnement** : la liste, le détail et le PDF passent par le rattachement au compte de la session. Une demande d'autrui répond comme une demande inconnue (404). Le PDF ne s'ouvre qu'une fois la demande transmise, comme sur le lien de suivi.
- **Conservation** (décision de l'Owner, 93e série) : sans compte, les coordonnées s'effacent 30 jours après l'acquittement (`SITE_REQUESTS_RETENTION_DAYS`). Avec un compte confirmé (même e-mail), elles se gardent `SITE_ACCOUNT_REQUESTS_RETENTION_DAYS` jours (1095 d'usine), ou jusqu'à l'effacement du compte (PR 8). Cette durée ne peut pas être plus courte que la première. Les messages libres ne s'affichent pas dans le compte et gardent 30 jours.
- **Non couvert** : les demandes déjà effacées ne reviennent pas ; l'ancien historique et le partage par organisme sont hors de cette PR.

## Carnet du compte : coordonnées et adresses

- **Ouverture** (cercle C, quatrième PR) : `SITE_ACCOUNT_BOOK_ENABLED=1`, en plus de `SITE_ACCOUNTS_ENABLED=1`. Sinon, `/compte/carnet` dit que le carnet est indisponible, son API répond 404, et les formulaires de devis et de commande restent sans préremplissage.
- **Contenu** : le nom, le téléphone et la catégorie « Vous êtes » (mêmes règles qu'à l'inscription ; l'e-mail ne change pas ici), jusqu'à 20 adresses de livraison et une seule adresse de facturation. Une nouvelle adresse de facturation remplace l'ancienne. Table `site_account_address` (migration 031), qui part avec le compte.
- **Préremplissage** : avec une session, le formulaire reprend une fois les champs encore vides (nom, e-mail, téléphone ; adresses de la commande) et propose de choisir une autre adresse du carnet. Ce qui part est ce que le client voit et corrige : la demande garde sa propre copie, et modifier ou retirer une adresse du carnet ne réécrit aucune demande envoyée.
- **Cloisonnement** : lecture et écritures passent par la session, jamais par un identifiant de compte venu du navigateur. Une adresse d'un autre compte répond comme une adresse inconnue (404). Les écritures demandent l'origine du site et un corps JSON, comme les autres gestes du compte.
- **Limite** : 30 écritures acceptées par compte en 10 minutes. Un refus de validation ne compte pas, puisqu'il ne coûte rien au serveur. La limite par adresse réseau, commune aux gestes du compte, reste en place.
- **Retrait** : « Retirer » demande une confirmation dans la page, avec « Annuler ». Les messages d'enregistrement et de refus s'affichent près du formulaire ou de l'adresse concernés.
- **Non couvert** : la validité postale d'une adresse, l'existence d'une entreprise, un numéro SIRET à l'inscription le partage par organisme, et une adresse « par défaut » choisie par le client : le formulaire reprend la première adresse de livraison du carnet.

## Fermer son compte (cercle C, PR 8)

- **Ouverture** : `SITE_ACCOUNT_ERASURE_ENABLED=1`, en plus de `SITE_ACCOUNTS_ENABLED=1`. Éteint : la rubrique « Fermer mon compte » n'apparaît pas, `POST /api/compte/effacer` et le suivi répondent 404, et les deux routes de la Factory aussi, avant toute ouverture de base ou de trousseau (404, qu'elle lit « pas encore »). Les ordres déjà enregistrés restent, sans accusé, jusqu'à la réouverture.
- **Réauthentification** : session confirmée, mot de passe actuel revérifié par BetterAuth, et code de l'application (ou code de secours) quand la deuxième preuve est active. Un refus ne touche à rien.
- **Au clic, une seule transaction** (migration `032_site_account_erasure.sql`) :
  - les demandes de même e-mail confirmé se rattachent d'abord (règle de « Mes demandes »), même jamais ouvertes dans le compte ;
  - leurs références entrent dans un ordre `AE-AAAA-NNNNNN` (`site_account_erasure`), triées dans l'ordre des octets, 500 au plus par ordre ;
  - leurs coordonnées, adresses, références du client et PDF sont effacés sur le site (`site_erase_request`) ; numéros, lignes et montants restent ;
  - le compte est supprimé avec tout ce qui lui est rattaché : sessions de tous les appareils, mot de passe, deuxième preuve, liens, messages, panier du compte, carnet (coordonnées et adresses), rattachements, preuves en attente ; le brouillon du navigateur qui appartenait au compte est oublié, comme à la déconnexion ;
  - les fichiers privés des messages du compte et des accusés de ses demandes, écrits en mode fichier même si le site est passé depuis au mode gardé, entrent par leur seul nom dans une file durable (`site_account_erasure_file`). Ils sont supprimés après la validation, et une suppression refusée se reprend au geste suivant : rien n'est perdu ni oublié.
- **Suivi** : un lien privé `/compte/effacement#suivi=…` est donné une fois, au clic ; seule son empreinte est gardée. Il dit « effacement en cours » jusqu'à l'accusé de la Factory pour tous les ordres, puis « effacement effectué ».
Un compte sans aucune demande est effacé par le site sans émettre d'ordre. « Sans aucune demande » : aucune demande n'est liée
au compte, y compris une demande encore dans la boîte d'envoi et non lue ; la vérification se fait dans la même transaction que
la suppression, et la clôture du compte n'attend alors aucun accusé.

Son message de fin est alors la phrase courte « Votre compte PRODES est effacé. » (texte du site, pas celui réglé dans la Factory, qui parle des demandes).

- **Factory** (contrat `site_account_erasure.v1`, jeux partagés recopiés à l'octet dans `lib/site-accounts/fixtures/site_account_erasure_v1`, empreintes dans `SHA256SUMS`) : `GET /api/site/accounts/erasures` (portée `site_accounts.erasures_read`) donne les 100 premiers ordres sans accusé ; `POST /api/site/accounts/erasures/ack` (portée `site_accounts.erasures_ack`) ferme un ordre. Mêmes signatures et même trousseau que les routes des demandes (`PRODES_SITE_REQUESTS_KEYRING_PATH`), réponse signée par la clé d'accusé du site, sans quoi aucun 200 ne part. Le même accusé renvoyé est accepté de nouveau ; un autre accusé pour un ordre fermé est refusé (409). Un ordre ne se réécrit ni ne se supprime.
- **Message « effacement effectué »** (reco d'EC, en attente de l'Owner) : seule l'adresse est gardée, à part (`site_account_erasure_notice`), jusqu'à l'accusé et au plus sept jours. À l'accusé, en mode fichier, le message est écrit avec le texte `erased` réglé dans la Factory (sinon celui du site), puis l'adresse est supprimée ; le fichier du message entre dans la file, dû à la fin des sept jours. En mode gardé, rien n'est écrit et l'adresse est supprimée. Les accusés d'un même effacement passent un par un : le dernier écrit le message une seule fois. Passé sept jours, l'adresse est oubliée par l'entretien, repris à chaque geste de l'effacement et à chaque relève des événements par la Factory ; sans aucun de ces gestes, elle attend le suivant : le site n'a pas de tâche planifiée, la relève de la Factory en tient lieu tant qu'elle tourne. Ne rien garder : retirer la table et son appel `keepAddressForNotice`.
- **Non couvert** : aucun e-mail ne part (B) ; le test de schéma exige que toute table rattachée à un compte, panier et carnet compris, s'efface avec lui ; les messages libres envoyés avec la même adresse ne sont pas rattachés au compte et gardent leur durée de 30 jours ; les sauvegardes de la base ne sont pas effacées.

## Purge des comptes inactifs (migration `034_site_account_purge.sql`)

- **Comptes confirmés : aucun effacement possible aujourd'hui** : le site n'a pas d'envoi réel. Un message écrit en fichier n'est pas un préavis reçu. Sans transport passé par l'appelant, la fonction n'écrit ni n'efface rien, même allumée et avec `--apply`.
- **Ouverture** : `SITE_ACCOUNT_PURGE_ENABLED=1`, en plus des comptes et de la fermeture de compte ouverts.
- **Inactif** (définition technique par défaut) : ni création, ni connexion, ni session, ni demande ou commande rattachée ou faite avec l'adresse confirmée, depuis 1 095 jours.
- **Préavis** : 30 jours avant, un message qui donne la date ; sa preuve d'envoi est l'heure rendue par le transport. Un seul par activité ; toute connexion ou demande l'annule.
- **Effacement** : 30 jours au moins après l'envoi prouvé, par le même chemin que la fermeture par le client (ordre pour la Factory compris).
- **Jamais confirmés** : effacés 30 jours après l'inscription, sans préavis ni e-mail, avec `--apply` et la purge ouverte ; une confirmation avant ce délai les en sort. **Garde** : seulement si l'appelant fournit le transport réel (le site peut alors envoyer le lien de confirmation) ; sans lui, essai à blanc seulement, et le journal le dit. Il faut en plus, pour cette inscription, un lien dont l'envoi est prouvé depuis 30 jours (migration `035_site_account_confirm_delivery.sql`) : l'envoi réel, quand il existera, devra appeler `recordConfirmationDelivery`.
- **Lancement** : `npm run accounts:purge` liste des identifiants de compte et des compteurs. Aucune tâche planifiée.
