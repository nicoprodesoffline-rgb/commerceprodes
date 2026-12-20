# Contrats Factory ↔ SITE, version 2 (cercle 3, lignes 3.1 et 3.2)

Écrit le 17/11/2026 (lot V, issue #112). Ajouté **à côté** du contrat gelé [`c0_site_v1.md`](c0_site_v1.md), qui reste la référence de
tout ce que ce document ne change pas : lecture stricte et octets canoniques (§4), digests (§5), formats (§6), signature et clés (§7),
étapes et codes (§8.2, §13). Rien n'est modifié sous `c0/` : la v1 se lit et s'active comme avant.

| Où | Quoi |
|---|---|
| `c0v2/python/c0_contracts_v2/` | Référence Python : `snapshot.py` (catalogue v2), `activation.py` (récepteur v1 + v2), `content.py` (contenus v2), `errors.py`, `runner.py` |
| `c0v2/ts/` | Jumeau TypeScript, mêmes noms de règles, même ordre ; le SITE le recopie comme il recopie `c0/ts/src` |
| `c0v2/fixtures/` | Jeux d'essai : cas, documents (octets canoniques), médias, `VERDICTS.json` (déclaré à la main), `EXPECTED_DIGESTS.json` (calculé) |
| `c0v2/tools/generate_fixtures.py` | Régénère les jeux d'essai ; `--check` prouve qu'ils sont reproductibles |

Parité (attendu V02) : la suite Python (`tests/contracts/test_c0v2_parity.py`) et la suite TypeScript (`c0v2/ts/test`) comparent chaque
résultat au **même** `EXPECTED_DIGESTS.json` ; mêmes octets, même empreinte des deux côtés.

## 1. Versions

| Document | Version | Clé de signature | Domaine de signature | Accusé |
|---|---|---|---|---|
| Catalogue | `site_snapshot.v2` | celle de la v1 (portée `site_snapshot.publish`) | `prodes.c0.sig.site_snapshot.v2` | `site_activation.v1`, inchangé |
| Contenus | `site_content.v2` | la même | `prodes.c0.sig.site_content.v2` | `site_content_activation.v2` (portée `activation_ack`) |

Domaines de hachage : `prodes.c0.site_snapshot.v2`, `prodes.c0.basis.v2`, `prodes.c0.site_content.v2`, `prodes.c0.active_content.v2`.
Les domaines séparent les versions : une signature v1 ne couvre jamais un document v2, une signature de catalogue ne couvre jamais des
contenus (cas `v2_signed_under_the_v1_domain`, `content_signed_under_the_catalogue_domain`). Aucune clé nouvelle sur le poste.

Un SITE qui lit la v2 lit aussi la v1 : un document `site_snapshot.v1` passe par le récepteur v1 gelé (V03). Un SITE resté en v1
refuse un document v2 à l'étape `version`, code `SCHEMA_UNSUPPORTED`, sans changer le catalogue servi (V05). Le premier catalogue v2
prend une génération v1 active comme base (séquence, empreinte, retraits expliqués), cas `v2_after_a_v1_active`.

CA-8b conserve `site_content.v2` et ses domaines : le §1 distingue les versions et domaines, sans imposer de nouvelle version pour
une clé facultative. Les documents antérieurs restent valides (absence de `pdf_layout` admise). Cela ne rend pas les anciens
lecteurs capables de lire une clé nouvelle : l'ordre de mise en service décrit au §4 est obligatoire.

## 2. `site_snapshot.v2`

Même enveloppe, même couverture, même registre d'identité, mêmes comptes qu'en v1. **Chaque champ ajouté est présent dans chaque
document** (ensemble de clés exact) : `null` ou liste vide tant que sa ligne attend une réponse de l'Owner ; une clé absente ou inconnue
est un refus `SNAPSHOT_INVALID` avec sa règle (V04). **Une seule exception** (EC, 26/11) : `family.own_range` peut manquer, et absent
vaut `false` (cas `v2_own_range_absent_reads_false`). La Factory l'envoie toujours.

| Objet | Champ ajouté | Format | Règle (`detail.rules`) | Ligne |
|---|---|---|---|---|
| Rubrique | `position` | entier 1 … 1 000 000 (ordre parmi les rubriques sœurs) | `category.position` | 3.22 |
| Rubrique | `intro_text` | texte ≤ 5 000, lignes admises, ou `null` | `category.intro_text` | 3.22 |
| Rubrique | `image_sha256` | empreinte d'un média déclaré, ou `null` | `category.image_sha256` ; inconnue → `MEDIA_MISSING` | 3.22 |
| Rubrique | `seo_title`, `seo_description` | texte ≤ 200 / ≤ 1 000, ou `null` | `category.seo_title`, `category.seo_description` | 3.13 |
| Rubrique | `hidden` | booléen (masquée du menu et du plan du site, pas retirée) | `category.hidden` | 3.22 |
| Famille | `seo_title`, `seo_description` | texte ≤ 200 / ≤ 1 000, ou `null` (le SITE prend alors le nom) | `family.seo_title`, `family.seo_description` | 3.13 |
| Famille | `slug_aliases` | anciennes adresses, triées, uniques ; aucune n'est l'adresse ou l'alias d'une autre famille | `family.slug_aliases`, `family.slug_aliases_order`, `families.slug_unique` | 3.18 |
| Famille | `first_published_at_utc` | instant UTC de la **première arrivée sur le SITE** (décision Owner du 17/11, N01–N03) : retenu par la Factory à l'accusé d'activation, jamais changé ensuite, même après une dépublication ; une famille qui n'est jamais arrivée porte l'instant du document qui la publie | `family.first_published_at_utc` | 3.20 |
| Famille | `category_positions` | `[{category_key, position}]`, triée, seulement dans les rubriques de la famille ; liste vide = ordre par défaut du SITE | `family.category_positions` | 3.21 |
| Famille | `characteristics` | `[{label ≤ 100, value ≤ 500}]`, ≤ 200, libellés uniques, ordre de la Factory | `family.characteristics`, `family.characteristics_unique` | 3.14 |
| Famille | `delivery_delay` | texte ≤ 120, ou `null` : le délai de livraison du fournisseur de la famille, tel que saisi dans la Factory (écran « Délais de livraison ») ; `null` quand il n'y en a pas UN seul (aucun saisi, un pack, ou des fournisseurs aux délais différents), jamais une valeur par défaut ; le SITE n'affiche rien pour `null` | `family.delivery_delay` | 49e série (25/11) |
| Famille | `own_range` | `true` ou `false`. La Factory le donne toujours ; **absent, il vaut `false`**, et `null` ou un texte sont refusés. Ainsi un SITE déjà à jour accepte les catalogues d'une Factory d'avant CA-5, et un retour arrière de la Factory seule ne casse rien. Le SITE doit donc être mis à jour **avant la Factory, ou en même temps** : un SITE d'avant cette règle refuse un catalogue qui porte la clé. La famille est de la **gamme propre de Prodes** selon le réglage de l'écran « Relations de catalogue » (son fournisseur, ou son mot dans le nom de la famille ou la désignation d'un de ses produits). Jamais le réglage lui-même : ni le fournisseur, ni le mot. Changer le réglage republie le catalogue | `family.own_range` | CA-5 (Owner A.4-d1, 24/11) |
| Famille | `documents` | `[{label, kind: TECHNICAL_SHEET\|NOTICE\|OTHER, sha256, mime: application/pdf, size ≤ 30 Mio}]`, triée par empreinte | `family.documents`, `family.documents_order` | 3.15 |
| Variante | `pack` | `{paid_units, free_units}` (entiers ≥ 1) ou `null` | `item.pack` | 3.20 |
| Variante | `commercial_state` | `null`, `"on_request"` ou `"unavailable"` — clé **facultative** (la Factory ne l’envoie que réglée pour ; absente = `null`), liste fermée ; non nul : `public_sell_price_windows` **vide** | `item.keys`, `item.commercial_state`, `item.commercial_state_windows` | p18 (Owner 18/12) |
| Variante | `characteristics` | comme la famille : ce qui diffère d'une variante à l'autre | `item.characteristics`, `item.characteristics_unique` | 3.14 |
| Fenêtre de prix | `price_nature` | `BASE`, `PROMOTION`, `URGENCE` ou `null` | `window.price_nature` | 3.20 |
| Fenêtre de prix | `reference_unit_amount` | montant > 0 sur toute nature de fenêtre : le **prix barré fourni par le fichier du Calculateur** (lot à prix fixe d'abord, M02), sinon `null` ; la Factory n'en calcule jamais | `window.reference_unit_amount` | 3.20 |
| Média | `derivatives` | `[{sha256, width, height, mime, size}]`, ≤ 8, largeurs strictement croissantes, empreintes uniques et distinctes des médias | `media.derivatives`, `media.derivatives_order`, `media.derivatives_unique` | 3.3 |
| Média | `alt` | texte ≤ 150, ou `null` | `media.alt` | 3.4 |
| Média | `public_name` | nom lisible de l'adresse `/media/<empreinte>/<nom>.webp` (format d'une adresse), ou `null` ; l'empreinte seule fait foi | `media.public_name` | 3.4 |

**Médias (§8.5 v1 étendu).** Une entrée **avec** dérivés est une image dont le SITE sert les dérivés : son `sha256` reste son identité
(c'est lui que nomment familles, variantes et rubriques), l'original reste dans la Factory et son `mime` peut être n'importe quel type
d'image (TIFF, GIF…, 30 Mio au plus) ; chaque dérivé est en PNG, JPEG ou WebP (`MEDIA_TYPE_REJECTED` sinon). Une entrée **sans** dérivé est
servie comme en v1 (PNG, JPEG ou WebP, 20 Mio au plus). À l'étape `media`, le SITE vérifie les octets qu'il sert
(`served_media`) : les dérivés d'une image dérivée, l'image elle-même sinon, et chaque document PDF (signature `%PDF-`). L'original
d'une image dérivée n'est jamais exigé (cas `v2_accepted`).

**Ordre des contrôles de forme**, identique dans les deux langages : dans chaque objet, l'ensemble exact des clés, puis les champs v1
dans l'ordre v1, puis les champs v2 dans l'ordre du tableau ci-dessus. Les règles sémantiques v1 gardent leur nom ; les adresses
`slug_aliases` entrent dans l'espace des adresses (`families.slug_unique`) ; l'image d'une rubrique compte comme utilisée
(`media_refs.orphan`).

## 3. Récepteur v1 + v2 (`activation.py`)

Mêmes entrées et même résultat que `evaluate_publication` v1 (`stage`, `ack`, `detail`). Mêmes douze étapes pour un document v2, avec
les règles v2 et l'étape `media` du §2 ; identité, couverture, retenue et sûreté sont les fonctions v1 (elles ne lisent que des clés
v1). L'accusé est `build_ack` v1 : la Factory le vérifie avec `verify_ack` v1, sans changement (cas `v2_ack_verified_by_v1`). La
preuve de couverture avant envoi est `check_source_coverage` sur la validation v2, avec le même manifeste privé.

### 3.1 Fonctions métier (`site_business.v1`) sur un catalogue v2

Les fonctions métier v1 (`select_price`, `validate_quote_request`, `validate_order_submit`, `lookup_receipt`) sont gelées et exigent un
`site_snapshot.v1` bien formé. Sur un SITE qui sert un catalogue v2, elles reçoivent sa **vue v1** (`business.v1_view`, `v1View` en
TypeScript) : même enveloppe, rubriques, familles, variantes et fenêtres réduites à leurs clés v1, sans médias (aucune fonction métier
ne lit un média). Mêmes prix, mêmes codes, mêmes résultats ; un catalogue v1 passe tel quel. Le SITE appelle `c0v2` (`business.ts` :
`selectPrice`, `generationOf` + `selectPriceIn`, `validateQuoteRequest`, `validateOrderSubmit`), jamais la v1 sur un document v2.

### 3.2 Promotions, lots et caractéristiques lus par le SITE (3.14, 3.20 ; décisions de l'Owner du 17/11)

- **Famille en promotion** (pastille, univers `/promotions`, entrée de menu ; M01, M04–M07) : une de ses variantes a, à l'instant
  servi, une fenêtre `price_nature = PROMOTION` **ou** une fenêtre qui porte un `reference_unit_amount` (lot à prix fixe avec prix barré
  du Calculateur, M02 : F4 est en promotion sur une fenêtre `BASE`). Une fenêtre est en cours si `valid_from_utc ≤ instant` et
  (`valid_until_utc` nul ou `instant < valid_until_utc`). `valid_until_utc` ne s'affiche jamais au public (M05).
- **Prix barré** : `reference_unit_amount`, fourni par le fichier du Calculateur, jamais calculé ; économie = `reference_unit_amount −
  unit_amount` ; absent, rien n'est barré (M03).
- **Lot** : `item.pack = {paid_units, free_units}` pour « N achetés + M offerts » d'un seul produit ; `null` pour tout autre article.
- **État commercial** (lot p18 ; décisions de l’Owner du 18/12 sur la page : p18-prix-sur-demande, p18-temporairement-indisponible ;
  accord d'EC et d'EC-Commerce le 18/12) : `item.commercial_state`, posé et levé à la main dans la Factory.
  - `"on_request"` — « Prix sur demande » : l'article est publié **sans prix** ; le SITE dit « Prix sur demande » avec la demande de devis,
    sans panier. Le motif (« sans prix d'achat », « vente pas encore calculée ») reste interne à la Factory et n'est jamais envoyé. Il
    tombe seul côté Factory dès qu'un prix de vente du Calculateur arrive après sa pose : le catalogue suivant porte alors `null` et ses
    fenêtres.
  - `"unavailable"` — « Temporairement indisponible » : l'article est publié avec la mention, **prix masqué** : ses prix ne sont pas
    envoyés du tout (aucune fenêtre), panier fermé, devis possible. Les prix enregistrés dans la Factory ne changent pas.
  - Non nul, `public_sell_price_windows` est **vide** (`item.commercial_state_windows` sinon) ; l'article reste `READY`, compté dans la
    couverture, et n'est ni `SELL_MISSING` (`item_without_window`) ni `CATALOG_UNSAFE` pour cette absence : les deux règles de la v1
    s'appliquent à tout autre article, inchangées (la v1 gelée n'est pas touchée).
  - Prix sur devis de démonstration (`rq-`, D4) : `"on_request"` le remplace ; si la Factory avait les deux pour un article, l'état
    l'emporte et aucune fenêtre ne part, `rq-` comprise.
  - Le blocage du panier et de la commande est celui du SITE (`PRICE_WINDOW_UNAVAILABLE`) ; le devis non chiffré y est accepté. Une
    famille mixte s'affiche selon les règles du SITE (EC-Commerce, 18/12), rien n'est calculé ici.
  - Cas : `V2_CATALOGUE.v2_commercial_state_on_request`, `…_unavailable`, `…_absent` (acceptés ; clé absente = `null`) ;
    `…_with_windows`, `…_unknown`, `…_instead_of_a_key` et `v2_item_unknown_key` (refusés : la clé facultative ne remplace pas une
    clé obligatoire et n'en ouvre aucune autre).
- **Caractéristiques** (C01–C03) : servies à la recherche **et affichées** sur la fiche (onglet), dans le comparateur et sur les
  cartes (mention Matière) — décision de l'Owner a-f055f9 (13/12) : « Oui, champs publics seulement ». Le SITE n'affiche que ce
  qu'il reçoit ici, avec le même filtre que la recherche (rien d'interne), **hors les libellés réservés de `site_filters_v1` qui ne
  s'affichent jamais comme caractéristique** (`Pastille`, `Teinte`, `Reflet`) ; une famille sans caractéristique « Matière » n'a
  aucune mention sur sa carte (le SITE n'en fabrique pas). Aucun champ ni schéma nouveau. `label` et `value` s'affichent toujours
  échappés. Ce que les variantes publiées partagent est sur la famille, le reste sur la variante. La Factory n'en transmet
  aucune qui nomme ou cite un fournisseur, une marque, une référence, une norme, une garantie ou un prix (règle C03, garde éditoriale) ;
  une caractéristique écartée ne bloque jamais la famille.

### 3.3 Ordre des familles dans une rubrique (cercle A, CA-5 ; Owner A.4-d1 et A.4-d2, 24/11 ; Owner 82e série, 27/11)

Le SITE range les familles d'une page de rubrique **au moment de l'affichage**, à l'instant servi : une promotion qui commence ou une
nouveauté qui expire change l'ordre sans attendre un nouvel envoi. Cet ordre est celui de la page par défaut (« Pertinence »). Les tris
que le visiteur choisit (prix, nom), l'ordre de la recherche et celui des univers « Promotions » et « Nouveautés » ne changent pas.

1. **D'abord les familles rangées à la main dans cette rubrique** (Owner, 82e série : « opérateur first »), par leur `position` dans
   `category_positions` pour cette rubrique ; à place égale, par `public_family_key`. Une famille rangée à la main reste à sa place,
   même nouveauté, en promotion ou de la gamme propre. Une place dans une autre rubrique ne compte pas ici.
2. **Puis les autres, en quatre groupes, dans cet ordre** ; une famille est dans le premier groupe auquel elle appartient :
   1. la **gamme propre** : `family.own_range = true` (§2 ; absent vaut `false`) ;
   2. les **promotions** : la famille est en promotion à l'instant servi (§3.2) ;
   3. les **nouveautés** : la famille est une nouveauté à l'instant servi, selon la règle de `shop.novelty_days` et `shop.novelty_count`
      (§4, la même que l'univers « Nouveautés »), de la plus récente à la plus ancienne (`first_published_at_utc`) ;
   4. **le reste**.
3. **Dans chaque groupe, puis entre nouveautés de même date** : le nom, par sa **clé de nom**, comparée caractère par caractère,
   sans ordre numérique (« Banc 10 » avant « Banc 2 ») ; dernier départage : `public_family_key`. La clé de nom est la même dans les
   deux langages, et c'est voulu : un `Intl.Collator("fr")` ne se reproduit pas à l'identique en Python, et la Factory doit montrer
   l'ordre exact du site. Elle se calcule ainsi, dans cet ordre :
   1. mettre le nom en minuscules (`str.lower()` en Python, `toLowerCase()` en TypeScript) ;
   2. le décomposer en forme NFD ;
   3. retirer chaque marque combinante, c'est-à-dire les caractères de catégorie Unicode `M` (`\p{M}`) ;
   4. comparer point de code par point de code (pas par unité UTF-16).

   Exemples : « Écran » se range comme « ecran », donc avant « Etagère » (« etagere ») ; « BANC » et « banc » sont égaux, et la clé
   publique les départage.
4. **Une famille qui n'est plus une nouveauté** (Owner, 82e série : la reco) quitte son groupe et reprend sa place normale : par son
   nom dans son groupe, jamais le bas de la liste par principe.

**Une seule règle des deux côtés** : `c0v2/python/c0_contracts_v2/rubric.py` (`order_rubric`) et son jumeau `c0v2/ts/src/rubric.ts`
(`orderRubric`), sur les jeux d'essai `V2_RUBRIC`. Le SITE l'appelle à l'affichage ; la Factory l'appelle pour montrer à l'opérateur
l'ordre que le SITE affichera. La forme du catalogue ne change pas : il n'y a pas d'ordre de déploiement.

**Côté Factory**, une famille n'a de `position` dans une rubrique que si l'opérateur l'y a placée lui-même (« Mettre en tête »,
« Ranger à la main ») ; « Rendre à la règle » la lui retire. Ranger une famille ne range jamais les autres.

## 4. `site_content.v2`

Un seul document porte tout ce que le SITE sert hors du catalogue ; il remplace le dossier partagé `site_content.v1` (V08) et passe par
le même canal que le catalogue : envoi, vérification, activation, accusé signé.

```text
{ contract_version:"site_content.v2", publication_id, content_sequence:int>=1, generated_at_utc, catalogue_sequence:int|null,
  shop:{ phone|null, email|null, address|null, opening_hours|null, delivery_note|null, footer_links:[{label, path}],
         novelty_days:1..365, novelty_count:1..200, tagline?:texte, legal_notice?:texte },  (nouveautés N04 : au plus novelty_count familles arrivées depuis novelty_days jours ; départ 60 et 24)
  announcement:{ text, link|null, starts_at_utc, ends_at_utc|null } | null,
  maintenance:{ active, message|null },            (active ⇒ message)
                                                   (CA-2 : « partielle » — le SITE garde le catalogue visible avec le message en bandeau et ferme seulement devis, commande et message ; la forme ne change pas)
  redirects:[{ from_path, to_path, status: 301|308 }],
  pages:[{ key, slug, title, revision, seo_title|null, seo_description|null, canonical|null,
           sections:[{type, data, starts_at_utc?, ends_at_utc?}],     (CA-4 : dates facultatives d'un bloc, de tout type)
           nav:{ show_in_bar, order } }],
  relations:[{ source, target, kind: COMPLEMENTAIRE|LIE|UPSELL, order }],
  pdf_layout?:{ blocks:[images|description|caracteristiques|prix|coordonnees], font:"Helvetica",
                extra_photos:0..8, retention_days:0..365, contact:texte|null } | null,
  payload_sha256 }
```

**Maxime de l'accueil et bloc légal (`shop.tagline`, `shop.legal_notice`).** Deux clés facultatives de `shop`, indépendantes. Réglage
rempli : la clé porte le texte ; réglage vide : la clé est **absente** (jamais `null`, jamais `""`).

| Clé | Format | Absente |
|---|---|---|
| `tagline` | texte non blanc, sans retour à la ligne (CR, LF) ni tabulation, 120 points de code au plus | le SITE affiche sa maxime par défaut |
| `legal_notice` | texte non blanc, retours à la ligne et tabulations admis, 2 000 points de code au plus | le SITE n'ajoute aucun bloc légal |

`legal_notice` porte l'identité légale de l'éditeur du SITE ; le SITE l'affiche là où il montre cette identité (fiche produit PDF, page
des mentions légales ; le choix des emplacements lui appartient) et ne la reconstruit pas des coordonnées. Texte littéral, jamais du
HTML. La Factory n'en vérifie pas le fond ; le texte réel est confirmé par le propriétaire du SITE avant envoi, et aucun jeu d'essai
ne porte de valeur réelle. Toute autre valeur refuse le contenu (`CONTENT_INVALID`, règle `shop.tagline` ou `shop.legal_notice`) ; toute
autre clé reste refusée (`shop.keys`). Présentes, elles entrent dans `payload_sha256` ; absentes, l'envoi est identique à l'octet.
L'aperçu d'une page (§4.5) ne porte pas `shop`. **Ordre de mise à jour** : un lecteur plus ancien refuse tout le contenu s'il reçoit
l'une de ces clés ; le SITE qui les accepte est posé d'abord, puis la Factory ; avant de revenir à un SITE ancien, vider les réglages et
envoyer le contenu.

**Gabarit de fiche PDF (CA-8b).** `pdf_layout` est facultatif : absent ou `null`, le SITE ne propose pas de fiche PDF.
Toutes les autres clés de l'enveloppe restent obligatoires ; une clé inconnue reste refusée (`envelope.keys`).
Quand `pdf_layout` est un objet, ses cinq clés sont obligatoires et aucune autre n'est admise (`pdf_layout.keys`).

| Champ | Format | Règle (`CONTENT_INVALID`, `detail.rules`) |
|---|---|---|
| `blocks` | Liste **ordonnée** des seuls blocs **affichés**, de 0 à 5, chacun au plus une fois : `images`, `description`, `caracteristiques`, `prix`, `coordonnees`. Liste vide admise ; ni tri ni ajout implicite. Le nom de la famille reste toujours en titre, hors de cette liste. | `pdf_layout.blocks` |
| `font` | Une seule valeur, `"Helvetica"` (casse exacte). | `pdf_layout.font` |
| `extra_photos` | Entier de 0 à 8 : photos **en plus de la principale**. Les booléens et textes sont refusés. | `pdf_layout.extra_photos` |
| `retention_days` | Entier de 0 à 365 ; 0 = aucune fiche gardée, chaque demande la fabrique ; booléens et textes refusés. | `pdf_layout.retention_days` |
| `contact` | Texte non blanc de 2 000 points de code Unicode au plus, lignes admises, sans caractères de contrôle (règle texte commune), ou `null`. Texte littéral, jamais HTML à interpréter. Coordonnées vides côté Factory → `null`. | `pdf_layout.contact` |

La forme est vérifiée après les champs existants, dans l'ordre : clés, blocs, police, photos, conservation, coordonnées.
Tout écart refuse le contenu à l'étape `shape` avec `CONTENT_INVALID` et la première règle en échec. Le gabarit entier, y compris
l'ordre des blocs, entre dans `payload_sha256` et donc dans la signature et l'accusé, comme les autres champs (§4.2).

**Compatibilité et branchement.** Le lecteur TypeScript d'avant CA-8b refuse toute clé inconnue au niveau du document :
`c0v2/ts/src/content.ts:257` à la base `53425d64` appelle `f.exactKeys(value, ENVELOPE_KEYS)` (`envelope.keys`). Envoyer la nouvelle
clé avant la mise à jour du SITE ferait donc refuser tout le contenu. CA-8b a préparé les validateurs jumeaux et
`site_content/fiche_pdf_settings.py`, conversion pure de l'instantané `current()` des réglages `fiche_pdf.*` : elle filtre les blocs
masqués dans l'ordre réglé, fixe Helvetica et convertit les coordonnées vides en `null` (`wire_layout`) ; `build_pdf_layout` refuse en
plus une valeur hors contrat sans la tronquer. Le SITE V5 lit la clé (`c0v2/ts/src/content.ts` l. 283 et 302 à `ccdaa685`, oui
d'EC-Commerce du 14/12) : `site_content/channel.py:build_document` émet donc toujours `pdf_layout`, avant l'empreinte et la signature.
Des réglages hors contrat ne sont ni omis ni tronqués : le document est enregistré `INVALID` par `record`, la règle
`pdf_layout.<champ>` est gardée dans son détail, et rien ne part. Aucun PDF n'est envoyé par ce contrat : le SITE le fabrique.

### 4.1 Sections

Les quatre types v1 gardent leurs clés (une clé absente = non donnée), plus :

| Type | Clés de `data` (obligatoires en gras) | Ligne |
|---|---|---|
| `hero` | **`title`**, `text`, `link`, `link_label`, `image_sha256` (bandeau choisi, média du catalogue servi) | 3.24 |
| `category_grid` | `title`, **`categories`** (1 à 24 clés de rubrique du catalogue servi) | v1 |
| `product_carousel` | `title`, **`families`** (1 à 24 clés de famille du catalogue servi) | v1 |
| `text_image` | `title`, **`text`**, **`media_sha`**, `image_alt` (`""` = image décorative) | v1 |
| `faq` | `title`, **`questions`** : 1 à 100 `{question ≤ 300, answer ≤ 5 000}` | 3.24 |
| `rich_text` | `title`, **`text`** (≤ 20 000, lignes admises ; paragraphes et liens, voir ci-dessous) | 3.24, CA-3 |
| `selection` | `title`, **`source`** (`promotions`, `novelties`, `category`, `supplier`, `own_range`), **`families`** (la réserve : 1 à 200 clés de famille du catalogue servi, dans l'ordre des rubriques), **`shown`** (1 à 24), **`rotation`** (`fixed`, `daily`) | CA-4 |

**Texte libre : paragraphes et liens (cercle A, CA-3 ; Owner A.6-d1, 24/11 ; GO d'EC du 26/11).** Le champ `text` du bloc `rich_text` garde sa
forme ; seule sa lecture change, et rien d'autre n'est mis en forme (ni gras, ni liste, ni titre, ni HTML).
- Une **ligne vide** (des espaces et des tabulations y sont admis), ou plusieurs, sépare deux **paragraphes**. Un retour à la ligne seul reste un retour à la ligne dans son paragraphe, comme avant CA-3. Les lignes vides et les espaces aux bords du texte et d'un paragraphe sont ignorés.
- `[libellé](/adresse)` est un **lien vers une page du SITE** : un libellé non vide de 100 caractères au plus (sans `[`, `]` ni retour à la ligne), une adresse locale (la même règle que les liens du pied de page et les redirections : elle commence par `/`, jamais `//`, jamais de schéma), sans espace ni parenthèse. 50 liens au plus dans un texte.
- Une écriture `[…](…)` dont l'adresse n'est pas locale, ou dont le libellé est vide ou trop long, **refuse le contenu** (`CONTENT_INVALID`, règle `section.text`). Tout autre crochet ou parenthèse est du texte. Un texte sans cette écriture se lit exactement comme avant.
- Le contrat ne vérifie pas que la page existe (il ne connaît pas le catalogue) : la Factory le dit à l'opérateur à l'enregistrement, le SITE montre le lien tel quel. Le SITE n'écrit jamais de HTML à partir du texte.
- Les deux jumeaux (`parse_rich_text` en Python, `parseRichText` en TypeScript) rendent les mêmes paragraphes et segments (`{text}` ou `{label, path}`), joués par `V2_RICHTEXT`.

**Bloc « selection » (cercle A, CA-4 ; Owner, 76e série, #130 7201854418 ; GO d'EC du 26/11).**
- La Factory résout la source en réserve à chaque envoi du contenu. Les promotions sont le prix barré venu du Calculateur, et rien d'autre (cercle 3).
- Le SITE ne connaît ni les fournisseurs ni le réglage de la gamme propre : `source` dit seulement d'où vient la réserve. Depuis CA-5, il reçoit dans le catalogue un oui ou un non par famille (`family.own_range`, §2), pour l'ordre des rubriques (§3.3), jamais le fournisseur ni le mot qui en décident.
- Une réserve vide n'est jamais envoyée (A.3-d1 : la Factory affiche « un bloc de l'accueil à compléter »). Le SITE refuse un bloc vide (`section.families`).
- La borne de 24 familles montrées est technique et commune aux deux côtés. Elle figure dans « Pas sur la page » des réglages.

**Ce que le SITE dessine** (`select_block`, même résultat en Python et en TypeScript) :
- **Le jour** est celui de Paris (`paris_day`), selon la règle européenne écrite sans base de fuseaux : UTC+2 du dernier dimanche de mars à 01:00 UTC jusqu'au dernier dimanche d'octobre à 01:00 UTC (exclu), UTC+1 sinon. Un bloc change donc à minuit à Paris, jamais à 1 h du matin.
- **Une réserve de Y ≤ X familles** est montrée entière, dans son ordre, sans tourner. Sinon, `fixed` montre les X premières. `daily` montre X familles à la suite à partir de la (n × X) mod Y-ième, en boucle, n étant le nombre de jours depuis le 1970-01-01. Sur Y jours, chaque famille est montrée autant de fois que les autres.
- **Les dates d'un bloc** : il est montré de `starts_at_utc` (inclus) à `ends_at_utc` (exclu), sans nouvel envoi. Un bloc hors de ses dates n'est pas dessiné.

### 4.2 Étapes et codes

`parse` (`PAYLOAD_MALFORMED`, plafond 8 Mio) → `canonical` (`INTEGRITY_MISMATCH`) → `version` (`SCHEMA_UNSUPPORTED`) → `shape`
(`CONTENT_INVALID`, la première règle) → `semantic` (`CONTENT_INVALID` avec ses règles ; `REFERENCE_MISSING` pour une rubrique, une famille
ou une image absente du catalogue servi) → `integrity` (`INTEGRITY_MISMATCH`) → `signature` (`SIGNATURE_INVALID`) → `sequence`
(`STALE_SEQUENCE`, `SEQUENCE_COLLISION`, ou l'accusé stocké rejoué `REPLAY_ACK`) → `ACTIVATED` et accusé. Un refus laisse servis les
contenus précédents (V09). `CONTENT_INVALID`, `REFERENCE_MISSING` et `PREVIEW_EXPIRED` (§4.5) sont les codes ajoutés (`c0v2/python/c0_contracts_v2/errors.py`).

Règles sémantiques : `redirects.order` (triées par `from_path`, uniques), `redirects.self`, `redirects.chain` (une cible n'est jamais
elle-même redirigée : un seul saut, S07), `redirects.page` (une page publiée n'est jamais redirigée), `pages.order` (triées par adresse,
uniques), `pages.key_unique`, `relations.order` (triées par source, type, ordre, cible ; ordres consécutifs à partir de 1),
`relations.pair` (pas de paire répétée, pas de famille liée à elle-même).

Accusé : `{contract_version:"site_content_activation.v2", outcome:"ACTIVATED", publication_id, content_sequence, payload_sha256,
active_digest, activated_at_utc, key_id, signature}` ; la Factory le vérifie avec `content.verify_ack` avant d'afficher « reçue par le
SITE ».

### 4.3 Adresses internes (ligne 3.31)

Un lien de page, un lien du pied de page, le lien du bandeau, une ancienne adresse et une cible de redirection sont des adresses
**internes au SITE** : elles commencent par `/`, jamais par `//` ni `/\`, sans schéma (`:` refusé), sans espace ni caractère de
contrôle, 500 caractères au plus ; une requête est admise (`/recherche?q=banc`, cible recommandée pour les étiquettes, Q-B3). Toute
autre cible est refusée `CONTENT_INVALID` (cas `redirect_to_another_host`, `redirect_with_a_scheme`).

Les réglages sont du texte : un réglage qui contient du HTML est accepté comme texte, et le SITE l'échappe à l'affichage (E03, cas
`content_html_in_a_setting`).

### 4.4 Transport (staging, comme `docs/SITE_TRANSPORT_STAGING.md` du catalogue)

Hors contrat au sens du §15 v1 : seuls octets, digests et signatures sont figés. Proposition retenue pour le cercle 3 :

| Document | Routes | En-têtes |
|---|---|---|
| Catalogue v2 | celles de la v1 : `POST stage` → `PUT media/{sha256}` pour **chaque octet servi** (`served_media`, pas `media_refs`) → `POST verify-media` → `POST activate` | `x-c0-key-id`, `x-c0-signature` = `sign_publication` **v2** (domaine `prodes.c0.sig.site_snapshot.v2`) |
| Contenus v2 | un seul appel `POST /api/site/content/activate`, corps = octets canoniques du document | `x-c0-key-id`, `x-c0-signature` = `sign_content` |

Réponse aux contenus : `200` avec `x-c0-outcome: ACTIVATED` ou `REPLAY_ACK` et l'accusé en corps ; refus `4xx` avec
`{accepted:false, outcome, error_codes, detail}`. Le SITE garde les contenus actifs et leur accusé ; un refus laisse servis les précédents.

### 4.5 Aperçu d'une page brouillon (`site_content_preview.v2`, ligne 3.26, B14)

Une seule page, jamais activée, jamais acquittée : le SITE la rend pour l'opérateur avant publication.

```text
{ contract_version:"site_content_preview.v2", page:<une page de site_content.v2>, generated_at_utc, expires_at_utc, payload_sha256 }
```

Hachage `prodes.c0.site_content_preview.v2` ; signature de la clé de publication, domaine `prodes.c0.sig.site_content_preview.v2`, contexte
`{generated_at_utc, payload_sha256}`. Étapes : `parse`, `canonical`, `version`, `shape` (`CONTENT_INVALID`, règles de la page), `semantic`
(`REFERENCE_MISSING` contre le catalogue servi), `integrity`, `signature`, `expiry` : `PREVIEW_EXPIRED` si `expires_at_utc` est passé
ou à plus de 30 minutes de l'horloge du SITE (le SITE ne garde jamais un aperçu plus longtemps). Résultat accepté : `PREVIEW_VALID`, avec
`page` et `expires_at_utc`.

Transport : `POST /api/site/content/preview`, corps = octets canoniques, en-têtes `x-c0-key-id`, `x-c0-signature` = `sign_preview` ;
réponse `200 {accepted:true, outcome:"PREVIEW_STORED", path:"/apercu/<preview_id>", expires_at_utc}`, le jeton tiré au hasard par le SITE
(le document n'en porte pas) ; refus `4xx` comme les contenus. La page d'aperçu est `noindex`, `no-store`, et répond 404 après expiration.

### 4.6 Aperçu d'un produit non créé (`site_content_preview_family.v1`, Q18-062)

Évaluateurs jumeaux `evaluate_family_preview`
(`c0v2/python/c0_contracts_v2/content.py`) et `evaluateFamilyPreview` (`c0v2/ts/src/content.ts`), jeux `V2_FAMILY_PREVIEW`. Exemples inventés.

#### 4.6.1 Objet

L'opérateur voit « comme sur le site » un produit qu'il est en train de saisir. Rien n'est créé ni enregistré côté Factory ; le SITE ne
publie rien, n'active rien, n'acquitte rien.

#### 4.6.2 Enveloppe (jeu de clés exact)

```text
{ contract_version:"site_content_preview_family.v1", family:{…}, media:[…], generated_at_utc, expires_at_utc, payload_sha256 }
```

Octets canoniques C0, 1 Mio au plus. Empreinte `prodes.c0.site_content_preview_family.v1` (document sans `payload_sha256`). Signature avec la
clé de publication, domaine `prodes.c0.sig.site_content_preview_family.v1`, contexte `{generated_at_utc, payload_sha256}`.

#### 4.6.3 `family` (jeu de clés exact)

| Clé | Valeur |
|---|---|
| `name` | texte, 200 au plus, **obligatoire** (sans désignation, le bouton attend) |
| `description_short` | texte sur plusieurs lignes, 1000 au plus, ou `null` |
| `description_long` | texte sur plusieurs lignes, 20 000 au plus, ou `null` |
| `axes` | liste de `{axis_key, label}` (`label` 100 au plus), vide pour un produit simple |
| `category_path` | liste de libellés (100 au plus chacun), de la racine à la rubrique ; vide pour « À classer » |
| `image_main_sha256` | empreinte d'une image de `media`, ou `null` |
| `characteristics` | liste de `{label, value}`, mêmes bornes que le catalogue, 200 au plus (Pastille, Teinte, Reflet compris) |
| `delivery_delay` | texte, 120 au plus, ou `null` |
| `documents` | liste de `{label, kind}` (`label` 200 au plus ; `kind` : `TECHNICAL_SHEET`, `NOTICE`, `OTHER`), 50 au plus ; des noms seuls, aucun fichier |
| `items` | au moins 1 ; **l'ordre est celui de l'affichage** |

Un texte non `null` n'est jamais vide ni fait d'espaces seuls ; une saisie vide s'envoie `null`.

#### 4.6.4 Article

Clés obligatoires : `variant_axes`, `media_refs`, `characteristics`. Clés facultatives : `pack`, `commercial_state` (absentes ou `null`
quand elles ne sont pas saisies ; absente se lit `null`). Aucune autre clé.

- `variant_axes` : objet, mêmes formes de clé et de valeur que `site_snapshot.v2` ; `{}` pour un produit simple. Une valeur absente s'écrit
  `rv-none`, jamais un texte vide. Trois clés sont reconnues au mot exact par la fiche et s'envoient sous ce nom : `type` (valeurs `Produit` /
  `Accessoire`), `accessoire`, `conditionnement`. Les autres clés sont libres. Aucune n'est gardée par le SITE ni rapprochée d'un axe publié.
  **Aucune valeur n'est imposée** sur ces clés : un axe libre nommé « Type » ou « Accessoire » avec d'autres valeurs (« Pliant ») est accepté ; la
  fiche ne met à part des accessoires que pour les articles dont `type` vaut `Accessoire`.
- Règles du catalogue, mêmes noms : `axis_key` au format `AXIS_KEY` et uniques (`family.axes`) ; les clés de `variant_axes` sont exactement
  celles de `axes` (`item.axes_match_family`) ; deux articles n'ont jamais la même combinaison (`family.combination_unique`).
- `media_refs` : empreintes d'images de `media`, dans l'ordre d'affichage.
- `characteristics` : comme la famille ; liste vide permise.
- `pack` : `{paid_units, free_units}` comme au catalogue. `commercial_state` : `on_request` ou `unavailable`.

Le SITE fabrique ses clés locales d'article (`apercu-1`…) ; il ne les affiche pas, ne les met ni dans l'adresse ni dans une mesure.

#### 4.6.5 Images

`media` : liste de `{sha256, mime, size}` sans doublon, `mime` `image/png`, `image/jpeg` ou `image/webp`, `size` de 1 à 20 Mio. Toute empreinte
citée par `family` ou un article est dans `media`, et **toute entrée de `media` est citée** (la route d'image ne sert que ces empreintes).

`sha256`, `mime` et `size` décrivent **les octets envoyés** (le dérivé public), jamais l'original, qui ne quitte pas la Factory (un original
TIFF, GIF ou de plus de 20 Mio passe par son dérivé). La Factory fabrique le dérivé avant l'envoi ; si une image n'est pas prête, elle le dit à
l'opérateur et n'envoie rien.

La Factory envoie chaque image absente du SITE **avant** le document, par la route signée existante `PUT /api/site/publish/media/{sha256}`.
Elle est servie seulement par `/apercu/<preview_id>/media/<sha>`, pour les empreintes du document et tant que l'aperçu vit.

#### 4.6.6 Schéma fermé

Comme partout en C0, chaque objet a son jeu de clés exact : une clé inconnue est refusée. Le format ne contient ni prix, ni clé publique, ni
référence, ni slug, ni fournisseur : il n'y a pas de liste d'interdits à part. La Factory construit le document à partir des seuls champs
ci-dessus, jamais en retirant des champs d'un objet plus riche.

#### 4.6.7 Étapes et codes (ceux de §4.5, aucun code nouveau)

Ordre : `parse`, `canonical`, `version`, `shape`, `semantic`, `integrity`, `signature`, `expiry`.

| Cas | Étape | Code | `detail.rules` |
|---|---|---|---|
| Plus de 1 Mio, à la route | avant l'évaluateur | réponse 413 `BODY_TOO_LARGE` (transport) | |
| Plus de 1 Mio (évaluateur seul, jeux communs), JSON illisible | parse | `PAYLOAD_MALFORMED` | |
| Octets non canoniques | canonical | `INTEGRITY_MISMATCH` | |
| Version inconnue, SITE antérieur | version | `SCHEMA_UNSUPPORTED` | |
| Clé en trop ou manquante, valeur hors borne, `items` vide | shape | `CONTENT_INVALID` | `envelope.keys`, `family.keys`, `family.<clé>`, `item.keys`, `item.<clé>`, `media.<clé>` |
| Axes non concordants, combinaison en double | shape | `CONTENT_INVALID` | `family.axes`, `item.axes_match_family`, `family.combination_unique` |
| Image citée hors `media`, entrée non citée, doublon | shape | `CONTENT_INVALID` | `media.unlisted`, `media.unused`, `media.duplicate` |
| Image de `media` que le SITE n'a pas (même empreinte **et** même taille) | semantic | `REFERENCE_MISSING` | |
| Empreinte fausse | integrity | `INTEGRITY_MISMATCH` | |
| Signature ou clé fausse | signature | `SIGNATURE_INVALID` | |
| Expiré, ou expiration à plus de 30 min de l'horloge du SITE | expiry | `PREVIEW_EXPIRED` | |

L'évaluateur (jumeaux Python et TypeScript) reçoit en entrée la liste des images détenues `{sha256, size}` : les jeux communs la portent.
Le type servi est celui du document (celui gardé avec l'image n'est qu'indicatif).

Accepté : `PREVIEW_VALID` ; réponse comme en §4.5 (`{accepted:true, outcome:"PREVIEW_STORED", path:"/apercu/<preview_id>", expires_at_utc}`).
Au-delà de 1 Mio, la Factory le voit avant d'envoyer et le dit à l'opérateur ; elle ne tronque jamais la liste des articles.

#### 4.6.8 Transport, vie, affichage

La durée de 30 minutes au plus est celle, existante, de `site_content_preview.v2` (§4.5), reprise telle quelle : aucune règle nouvelle. Les types
d'image et les 20 Mio viennent d'une cause technique (le SITE n'affiche pas un TIFF ; incident d'un fichier de 26 Mo le 18/12).

Même route que l'aperçu de page, `POST /api/site/content/preview` ; le SITE choisit selon `contract_version`. Aucun retrait actif : 404 après
expiration. Page `noindex`, `no-store` (route d'image comprise), bandeau « Aperçu : produit non publié », jamais au plan du site. Aucun prix,
aucun « dès », aucun palier, aucun panier ni devis, aucun PDF sur cette page (la fiche PDF d'aperçu est un document à part, §4.7), aucun JSON-LD, aucun lien vers une fiche.

#### 4.6.9 Jeux communs

Acceptés : minimal (produit simple, sans image ni texte), complet (variantes, images, pack, état commercial). Refusés : clé inconnue, `items` vide, `name` vide,
image non listée, image non citée, image absente du SITE, version inconnue, plus de 1 Mio, empreinte fausse, signature fausse, expiré,
expiration trop longue, axes non concordants, combinaison en double, doublon dans `media`, type d'image interdit, taille différente de
celle détenue, texte fait seulement d'espaces. Acceptés aussi : axe libre `type` à d'autres valeurs, famille à accessoires (`type`, `accessoire`, `rv-none`) et famille à conditionnement.

#### 4.6.10 Limites et pose

- Les images envoyées restent dans la base du SITE (aucune purge en v1) : dette à inscrire au registre.
- Aucune migration côté SITE d'après l'étude (même table d'aperçu) : à confirmer au code du SITE.
- L'ordre des valeurs suit l'ordre des articles envoyés. Le catalogue publié trie les articles par clé publique : cet ordre **ne sera pas
  reproduit** après publication.
- `pack` est accepté et n'est pas affiché sur la fiche (comme en ligne).
- Pose : SITE d'abord, puis Factory.

### 4.7 Fiche PDF d'un produit en préparation (`site_content_preview_family_pdf.v1`, Q18-012)

La fiche PDF d'aperçu est dessinée par le SITE, avec le même moteur que sa fiche PDF : la Factory la relaie et ne la dessine plus
elle-même. Rien n'est publié, rien n'est acquitté, aucun prix ni identifiant n'est inventé. Évaluateurs jumeaux
`evaluate_family_pdf_preview` et `evaluateFamilyPdfPreview`, jeux `V2_FAMILY_PDF`.

**Document** : les clés du §4.6 (mêmes règles) **plus** `pdf_layout`, objet obligatoire (jamais `null`) aux cinq clés et règles du §4
(`pdf_layout.keys`, `pdf_layout.<clé>`) : la mise en page que l'opérateur regarde, réglage en cours compris. `retention_days` n'a pas
d'effet ici : rien n'est gardé au-delà de l'aperçu. Empreinte `prodes.c0.site_content_preview_family_pdf.v1`, signature
`prodes.c0.sig.site_content_preview_family_pdf.v1`, contexte `{generated_at_utc, payload_sha256}`, clé de publication.

**Prix** (dans ce document seulement ; le §4.6 les refuse) : un article peut porter `price_windows`, liste de
`{quantity_min, quantity_max, unit_amount, valid_from_utc, valid_until_utc}` : les fenêtres de prix de vente que le Calculateur a déjà
données, ni saisies ni recalculées. `quantity_min` ≥ 1 ; `quantity_max` `null` ou ≥ `quantity_min` ; `unit_amount` montant C0 > 0, en
euros hors taxes ; `valid_until_utc` `null` ou postérieur à `valid_from_utc` (règle `item.price_windows`). Un article `on_request` ou
`unavailable` n'en porte aucune (`item.commercial_state_windows`). Le SITE montre les fenêtres valables à l'instant où il dessine le PDF
(`valid_from_utc` compris, `valid_until_utc` exclu), dans l'ordre reçu ; clé absente ou aucune fenêtre valable : aucun prix.

**Étapes, codes, transport** : ceux du §4.6 (même route `POST`, 1 Mio, images envoyées avant le document, 30 minutes au plus). Réponse
`{accepted:true, outcome:"PREVIEW_STORED", path:"/apercu/<preview_id>/pdf", expires_at_utc}` ; `GET path` répond `application/pdf`,
`no-store`, `noindex`, et 404 après expiration. Aucun fichier PDF n'est gardé. Une fiche qui ne se dessine pas répond une erreur : la
Factory le dit, sans se rabattre sur un dessin à elle. La Factory lit le PDF côté serveur et le sert sous sa propre route.

**Contenu servi** : le SITE ne lit que `shop.legal_notice` de son contenu ; le contact vient de `pdf_layout.contact`. Aucun catalogue.
Pose : SITE d'abord.

## 5. Jeux d'essai

142 cas, 100 documents, 8 médias ; tout est fictif et étiqueté `STAGING_FIXTURE` ; le catalogue est celui des attendus du cercle 3
(rubriques Bancs avec F1 à F3, Tables avec F4 et F5, Corbeilles vide). Les WebP sont des octets fixes écrits une fois avec Pillow ; les
originaux JPEG et TIFF ne sont décrits que par leur type, leur taille et leur empreinte, puisqu'ils ne quittent pas la Factory.

| Scénario | Ce qu'il prouve |
|---|---|
| `V2_CATALOGUE` | V01 (v2 activé, dérivés et document servis, originaux absents), rejeu, accusé vérifié par la v1, couverture prouvée, V04 (clé inconnue, clé v2 absente), V05 (SITE resté en v1), domaines séparés, dérivé ou document manquant, règles v2 ; CA-5 : `own_range` vrai sur F3, refusé s'il n'est ni vrai ni faux (texte ou `null`), accepté et lu faux s'il est absent |
| `V2_COEXISTENCE` | V03 (v1 lu par un SITE v2) et premier v2 sur une base v1 |
| `V2_BUSINESS` | §3.1 : prix d'une variante sur un catalogue v2 (fenêtre de base, promotion à partir de 10) et sur un catalogue v1 |
| `V2_PREVIEW` | B14 : aperçu accepté, expiré, gardé plus de 30 minutes, référence absente |
| `V2_CONTENT` | V07–V09 (activé, accusé vérifié, rejeu, séquence ancienne, référence absente), 3.31 (redirection vers un autre hôte ou avec un schéma), S07 (un seul saut), E03, maintenance sans message, clé inconnue ; CA-4 : blocs d'accueil acceptés, source, nombre montré (0, 25), rotation, réserve vide ou absente du catalogue, dates d'un bloc |
| `V2_RICHTEXT` | CA-3 : ce que le SITE dessine d'un texte libre : paragraphes, retour à la ligne gardé, lien local, crochets qui ne sont pas un lien, HTML tapé resté du texte |
| `V2_PDF_LAYOUT` | CA-8b : 49 cas (8 acceptés, 41 refusés) : absence, `null`, ordre, sous-ensemble et liste vide, bornes photos/jours, coordonnées multilignes et 2 000 points de code (dont hors plan de base), clés absentes/inconnues, types et valeurs refusés, gabarit couvert par hachage et signature. Les deux runners existants jouent `evaluate_content` sans nouvelle fonction de routage. |
| `V2_BLOCKS` | CA-4 : ce que le SITE dessine d'un bloc. Jour de Paris (avant le jour UTC, les deux changements d'heure), rotation quotidienne et retour au début, `fixed`, réserve plus petite que le nombre montré, bloc caché avant son début et dès sa fin |
| `V2_RUBRIC` | CA-5 : l'ordre d'une page de rubrique (§3.3). Rangées à la main d'abord, même nouveauté ou gamme propre ; place dans une autre rubrique ignorée ; gamme propre, promotions, nouveautés de la plus récente à la plus ancienne, le reste ; noms sans accents ni majuscules, « Banc 10 » avant « Banc 2 » ; ancienne nouveauté par son nom ; `own_range` absent ; départage par la clé ; rubrique vide |

## 6. Ce que ce contrat ne prouve pas

Qu'un SITE réel affiche ces champs (lot V côté SITE, lots B, I, R) ; que la Factory remplisse les champs des lignes en attente de l'Owner
(3.14, 3.15, 3.20 : présents, vides) ; la qualité visuelle des dérivés (lot I, I18). Les plafonds (≤ 200 caractéristiques, ≤ 50 documents,
≤ 20 000 redirections) sont des bornes de lecture stricte, pas des mesures.
Le jour de Paris des blocs d'accueil (CA-4, `paris_day`) repose sur la règle européenne d'aujourd'hui (passage à l'heure d'été le dernier
dimanche de mars, retour le dernier dimanche d'octobre, à 01:00 UTC), écrite dans le code des deux côtés sans base de fuseaux : si la
règle change, il faut la changer dans la Factory et sur le site, avec les jeux d'essai `V2_BLOCKS` (relecture de 8f, PR #222).
