# C0 — contrats Factory ↔ SITE v1 (`site_snapshot.v1`, `site_activation.v1`, `site_business.v1`, `site_events.v1`)

**Statut : `C0_FROZEN` (v1, 2026-10-23 ; regel du 2026-10-27 au code `f1cf9e277bd090a4e7947b39f2e3dd700eea9e42`, ajout `selectPriceIn` de l'arbitrage Owner A14, octets, verdicts et codes d'erreur inchangés ; regel du 2026-11-22 au code `728c4b074df6d5ada34b57b5558e3e18a256f729`, le nombre d'axes d'une famille n'est plus limité (décision de l'Owner de lever la limite d'axes partout, Factory et site : issue #130, commentaire 7070364651, et ses réponses aux questions Q14 et Q15 : issue #130, commentaire 7071587350 ; ligne 7.9 du cercle 7 ; relâchement strict, tout instantané valide reste valide, Factory et site livrés ensemble), octets, verdicts des fixtures et codes d'erreur inchangés) / `TESTED_SYNTHETIC` / `INTEGRATED_NOT_RUN`.** Gel prononcé par
l'orchestrateur Wave 0 (issue #24) au code `b88f5cdf2ca64eca8de4d19c077262e11f9e7e54` après deux cycles de review
indépendante adversariale (`FREEZE_RECOMMENDED`, `evidence/WAVE0/BC0/review/`). Toute modification des octets, des
verdicts ou des codes d'erreur est une **nouvelle version** de contrat, jamais une édition silencieuse de v1. `TESTED_SYNTHETIC` =
les fonctions pures Python et TypeScript donnent les mêmes octets et les mêmes verdicts sur le
corpus de fixtures synthétiques `STAGING_FIXTURE` ; rien n'est `INTEGRATED_REAL`.

## 1. Autorités, index, frontière

| Source | Rôle |
|---|---|
| `docs/roadmap/v5-1-authority-20261018/02_CONTRATS_C0_SITE_V1_20261018.md` @ `caf4f4b2` | Contrat C0 proposé (§0.1 identité inclus) — ce document le précise sans le contredire |
| `PRODES_V5_1_IMPLEMENTATION_CONSOLIDEE_20261018.md` §5.1, §5.2, §6.2, §6.7, §11.8 (K06, K10–K13), §11.9 (CE-T01…T20), §16.2 | Invariants et oracles |
| Issue #25 (ID-T01…T14), issue #24 (mandat EC BC0 + rattachement #25) | Identité publique |
| `catalog/domain/canonical_json.py` @ `84a49dcb` | Sérialisation canonique réutilisée telle quelle |

Fichiers du contrat :

- ce document (normatif, index) ;
- [`c0_public_identity_v1.md`](c0_public_identity_v1.md) — `public_item_key` / `public_family_key` (#25) ;
- `c0/fixtures/` — golden fixtures, `VERDICTS.json` (oracle déclaré), `EXPECTED_DIGESTS.json` (calculé) ;
- `c0/python/c0_contracts/` et `c0/ts/src/` — les deux implémentations des fonctions pures ;
- `c0/README.md` — exécution des deux suites et de la comparaison `C0_PARITY_OK`.

Ce contrat fige **des frontières** (DTO, octets, digests, signatures, verdicts). Il ne crée ni modèle
Django, ni migration, ni receiver, ni UI, ni moteur de prix, ni règle fiscale.

## 2. Périmètre des quatre contrats

| Contrat | Producteur | Consommateur | Fonctions pures (Python / TS) |
|---|---|---|---|
| `site_snapshot.v1` | Factory (L9b) | SITE receiver (L9a) | `validate_snapshot`, `check_source_coverage` (côté Factory) |
| `site_activation.v1` | SITE (L9a) | Factory (ACK) | `evaluate_publication`, `check_coverage`, `build_ack` (SITE seulement), `verify_ack` (Factory) |
| `site_business.v1` | client SITE (navigateur, non fiable) | serveur SITE (L10) | `select_price`, `validate_quote_request`, `validate_order_submit`, `lookup_receipt` |
| `site_events.v1` | SITE outbox (L10) | poller Factory | `validate_event`, `validate_poll_request` |

Communes : `canonical_bytes`, `digest`, `sign` / `verify`, `check_public_key` (`key_problem`).
Aucune ne fait d'I/O réseau ni base : l'état (génération ACTIVE, registre d'idempotence, médias reçus,
horloge, trousseau de clés) est un **paramètre**.

## 3. Versions et compatibilité

- Chaque document porte `contract_version` (`site_snapshot.v1`, `site_activation.v1`, `site_business.v1`,
  `site_events.v1`). Une valeur absente ou inconnue est refusée `SCHEMA_UNSUPPORTED`, jamais interprétée.
- Les ensembles de clés sont **exacts** : une clé inconnue (ex. `price_public`, `purchase_price`,
  `tax_amount`, `email` dans un événement) est un refus (`SNAPSHOT_INVALID`, `INVALID_DATA`,
  `EVENT_PAYLOAD_INVALID`). Ajouter un champ = nouvelle version (`*.v2`), coexistence explicite côté
  consommateur, jamais une extension silencieuse.
- `event_version` (événements) est un entier (sinon `EVENT_PAYLOAD_INVALID`) ; toute valeur ≠ `1` (0, négatif, 2…)
  → `SCHEMA_UNSUPPORTED` (revue R-06, fixtures `event_version_0`, `event_version_minus_1`, `event_future_version`).
- Une valeur d'énumération connue mais non admise en v1 (`tax_basis_or_status: "TTC"`) est refusée.

## 4. Lecture stricte et sérialisation canonique (D1)

**Octets canoniques = canonical JSON V1 de la Factory** (`catalog.domain.canonical_json.canonical_json_bytes`) :
clés triées par **point de code Unicode** après NFC, chaînes NFC, séparateurs `,` et `:` sans espace,
UTF-8 sans BOM, `ensure_ascii=False`, ordre des listes conservé, échappements JSON standard
(`\"`, `\\`, `\b`, `\f`, `\n`, `\r`, `\t`, autres contrôles `\u00xx` en minuscules ; DEL et U+2028
restent bruts), entiers en décimal, `-0` écrit `0`, **aucun flottant**, NaN/Infinity refusés, clés
dupliquées après NFC refusées. Le TypeScript reproduit ces octets (`c0/ts/src/jsonc.ts`), vérifié par
les fixtures `C_CANONICAL.*` (dont l'ordre U+FFFD < U+1F600 que l'ordre UTF-16 inverserait).

**Lecture stricte** (avant toute validation, identique dans les deux langages), sinon `PAYLOAD_MALFORMED` :

1. UTF-8 strict, **BOM refusé**, taille ≤ plafond de la couche (snapshot 128 MiB, business et events 256 KiB) ;
2. JSON RFC 8259, espaces `SP HT LF CR` seulement, pas de virgule finale ;
3. nombres **entiers seulement** (`1.0`, `1e2`, `38.5` refusés), dans `[-(2^53-1), 2^53-1]` ;
4. clés dupliquées refusées (brutes, puis après NFC) ; surrogates isolés refusés ;
5. profondeur ≤ 64 conteneurs imbriqués.

Les validateurs lisent la valeur **normalisée NFC**.

**Octets exactement canoniques (revue R-05).** Pour `site_snapshot.v1` et `site_events.v1`, les octets reçus
DOIVENT être exactement égaux à leur propre forme canonique recalculée par le receiver :
`canonical_bytes(parse(bytes)) == bytes`, sinon `INTEGRITY_MISMATCH` (étape `canonical`, juste après `parse`,
avant toute autre validation). Indentation, ordre de clés différent, `\u00e9` au lieu de l'UTF-8 brut ou chaîne
non NFC sont donc refusés (`F_SIMPLE_READY.non_canonical_bytes`, `ascii_escaped_bytes`,
`F_QUOTE_ORDER.event_non_canonical_bytes`). Le replay « octet pour octet » est ainsi littéral. Les requêtes
`site_business.v1` (clients navigateur) restent lues avec la seule lecture stricte ci-dessus.

**Version Unicode (fail-closed, `DEFERRED_FOR_PROD`).** La normalisation NFC dépend de la version Unicode de
l'implémentation : Python 3.11.8 = Unicode 14.0.0 (`unicodedata.unidata_version`), Node 22.23.1 = Unicode 17.0
(`process.versions.unicode`, ICU 78.2). Une vingtaine de séquences de scripts ajoutés après Unicode 14
(ex. `U+105D2 U+0307`) composent différemment : Python accepte, Node refuse `INTEGRITY_MISMATCH` (étape
`canonical`). Le contrat **ne répare pas** cette divergence : le producteur et le consommateur de production
DOIVENT épingler la même version Unicode et la consigner ; à défaut, le comportement est un refus (jamais une
acceptation de deux octets différents). Le corpus de fixtures n'emploie aucun caractère postérieur à Unicode 14.

## 5. Digests et séparation de domaines (D2)

`digest(domain, value) = hex(sha256(utf8(domain) || 0x00 || canonical_bytes(value)))` — 64 caractères
hexadécimaux minuscules, **sans** préfixe `v1:` (différence assumée avec `versioned_digest` de la Factory,
dont le préfixe reste réservé aux états internes).

| Champ | Domaine | Préimage |
|---|---|---|
| `payload_sha256` | `prodes.c0.site_snapshot.v1` | enveloppe snapshot **sans** `payload_sha256` (aucune signature n'est dans l'enveloppe) |
| `coverage.expected_withdrawals_digest` | `prodes.c0.expected_withdrawals.v1` | `{previous_catalogue_sequence, previous_payload_sha256, expected_withdrawals}` |
| `coverage.source_coverage_digest` | `prodes.c0.source_coverage.v1` | manifeste privé de couverture (§8.4), calculé et vérifiable par la Factory seulement |
| `basis_digest` | `prodes.c0.basis.v1` | capture `channel_capture.v1` (Factory) ; opaque pour le SITE (format seulement). Fixtures : objet synthétique documenté dans `c0/tools/c0_fixture_lib.py` |
| `active_digest` (ACK) | `prodes.c0.active_generation.v1` | `{catalogue_sequence, payload_sha256, projection_id, publication_id, scope_key}` |
| `payload_digest` (événement) | `prodes.c0.site_events.payload.v1` | `payload` de l'événement |
| empreinte de requête (idempotence) | `prodes.c0.site_business.request.v1` | requête Quote/Order **sans** `idempotency_key`, `lines` triées (§10.4) |
| signature snapshot | `prodes.c0.sig.site_snapshot.v1` | contexte §7 |
| signature ACK | `prodes.c0.sig.activation_ack.v1` | ACK sans `signature` |
| média | — | `sha256` brut des **octets publics réellement servis** (adressage par contenu) |

## 6. Formats scalaires

| Type | Règle (regex en correspondance totale) |
|---|---|
| Instant | `YYYY-MM-DDTHH:MM:SSZ`, UTC seulement, pas d'offset, pas de fraction, date calendaire réelle, année ≥ 1970, pas de seconde intercalaire. Comparaison lexicographique = chronologique |
| Fenêtre | `[valid_from_utc, valid_until_utc)` ; `valid_until_utc: null` = non bornée ; `until > from` strictement |
| Quantité | entier `1…1 000 000` ; `quantity_min` inclusif, `quantity_max` inclusif ou `null`, `max ≥ min` |
| Money (D4) | chaîne `^(0|[1-9][0-9]{0,8})\.[0-9]{2}$` (**échelle fixe 2**), `unit_amount > 0`, `currency: "EUR"` seule valeur v1 ; arithmétique en centimes entiers (Python `int`, TS `BigInt`) ; aucun `Number` JS comme vérité |
| `tax_basis_or_status` | `HT` ou `UNQUALIFIED` en v1 (`TTC` connu mais refusé) ; aucune taxe ni frais calculé, transporté ou accepté du client |
| Jeton opaque | `^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$` (`publication_id`, `projection_id`, `rate_id`, `offer_price_version_public`, `event_id`, `object_ref`, `scope_key`, références) |
| `idempotency_key` | `^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$` |
| SHA-256 | `^[0-9a-f]{64}$` |
| Clés publiques | `^PI-[0-9A-HJKMNP-TV-Z]{9}$` (Item), `^PF-[0-9A-HJKMNP-TV-Z]{9}$` (Famille) + caractère de contrôle — voir [`c0_public_identity_v1.md`](c0_public_identity_v1.md) |
| Texte | non vide hors `HT LF VT FF CR SP`, longueur en points de code bornée, sans contrôle (sauf `HT LF CR` en multi-ligne) |
| Slug / catégorie / axe | `^[a-z0-9]+(?:-[a-z0-9]+)*$` (≤120 / ≤64), axe `^[a-z][a-z0-9_]{0,31}$` |

**Décision D4 — échelle monétaire 2, refus sans troncature.** `catalog/domain/calculator_pricing.py`
(`_CANONICAL_DECIMAL = -?(?:0|[1-9][0-9]*)(?:\.[0-9]*[1-9])?`) accepte une **échelle quelconque** et
`projections/adapters/calculator_return.py` lit des cellules Excel (`Decimal` d'une cellule numérique) :
un SELL Calculateur **peut** porter plus de 2 décimales (`UNKNOWN` sur le corpus réel, non lu). Le contrat
fixe donc : le producteur publie `unit_amount` à 2 décimales exactement (`"38.5"` canonique Factory →
`"38.50"`, simple mise en forme) ; un SELL dont la valeur exacte exige plus de 2 décimales **n'est pas
publiable** (Item `NON_READY`, motif `NOT_READY_SELL_MISSING`) — **jamais** arrondi ni tronqué. Le
receiver refuse tout montant hors format (`SNAPSHOT_INVALID`, fixture `F_SELL_WINDOWS.amount_three_decimals`).
La règle d'arrondi éventuelle est une décision propriétaire (§16).

## 7. Signature, clés, rotation (D3)

- Publication : en-têtes de transport `{key_id, signature}` (hors enveloppe, donc hors `payload_sha256`).
  `signature = hex(HMAC-SHA256(secret, "prodes.c0.sig.site_snapshot.v1" || 0x00 || canonical(contexte)))`,
  contexte = `{catalogue_sequence, payload_sha256, projection_id, publication_id, scope_key}`.
- Vérification **après** l'intégrité : la signature lie le `payload_sha256` recalculé, donc les octets.
- Trousseau : chaque clé a **un** `scope` (`site_snapshot.publish`, `activation_ack`, `site_events.read`)
  et un `status` : `ACTIVE` (signe et vérifie), `VERIFY_ONLY` (période de grâce de rotation : vérifie
  seulement), `RETIRED` (refusée). Clé inconnue, scope différent, statut `RETIRED`, signature absente ou
  mal formée → `SIGNATURE_INVALID`. Comparaison en temps constant (`hmac.compare_digest`, `timingSafeEqual`).
- **Validation du trousseau (revue R-02).** Une entrée n'est utilisable que si elle a exactement les clés
  `key_id, scope, status, secret_utf8`, un `key_id` jeton présent **une seule fois** dans le trousseau, un scope et
  un statut connus, et un `secret_utf8` chaîne d'au moins **32 octets UTF-8**. Sinon elle est traitée comme une
  clé inconnue : `SIGNATURE_INVALID` (ou `EVENT_UNAUTHORIZED` pour le polling), jamais une exception, jamais un
  HMAC calculé avec une clé vide ou courte. Fixtures : `F_SIMPLE_READY.signature_unknown_key_id`,
  `keyring_secret_absent`, `keyring_secret_empty`, `keyring_secret_short`, `keyring_duplicate_key_id`
  (`detail.rules: ["key_id_duplicate"]`),
  `signature_retired_key`.
- **ACK** : signé par le SITE seul avec une clé de scope `activation_ack` (`key_id` distinct). La
  Factory **vérifie** (`verify_ack`) et ne fabrique jamais d'ACK ; un ACK signé avec la clé de
  publication est refusé (`F_SIMPLE_READY.verify_ack_forged_publish_key`).
- Les credentials de publication ne donnent **aucun** accès aux événements (`EVENT_UNAUTHORIZED`).
- Secrets de test : uniquement `c0/fixtures/keys/test_keyring.json`, valeurs préfixées
  `TEST_SECRET_NOT_FOR_PRODUCTION`. Secrets réels : hors Git, `DEFERRED_FOR_PROD` (§15).

## 8. `site_snapshot.v1`

### 8.1 Enveloppe (toutes les clés obligatoires, ensemble exact)

```text
{ contract_version:"site_snapshot.v1", publication_id, projection_id, catalogue_sequence:int>=1,
  as_of_utc, generated_at_utc (as_of <= generated_at), scope:"FULL_READY_CATALOG", scope_key,
  data_label:"STAGING_FIXTURE"|"PRODUCTION", basis_digest,
  coverage:{ source_coverage_digest, source_universe_count, ready_count, non_ready_count,
             explicit_exclusion_count, unknown_count, previous_catalogue_sequence:int|null,
             previous_payload_sha256:hex|null, expected_withdrawals:[{public_item_key, reason}],
             expected_withdrawals_digest },
  categories:[{category_key, name, parent_category_key|null}],
  families:[{ public_family_key, slug, name, description_short, description_long,
              primary_category_key, secondary_category_keys:[...], image_main_sha256,
              axes:[{axis_key, label}],
              items:[{ public_item_key, status:"READY", variant_axes:{axis_key:value},
                       public_media_refs:[sha256], public_sell_price_windows:[
                         { rate_id, valid_from_utc, valid_until_utc|null, quantity_min,
                           quantity_max|null, unit_amount, currency:"EUR",
                           tax_basis_or_status, offer_price_version_public } ] }] }],
  media_refs:[{sha256, mime, size}], manifest_counts:{families, items, media},
  identity_registry:[{public_item_key, status:"SUPERSEDED"|"RETIRED", superseded_by|null}],
  payload_sha256 }
```

Ordres imposés (sinon `SNAPSHOT_INVALID`) : `categories` par clé, `families` par `public_family_key`,
`items` par `public_item_key`, fenêtres par `(valid_from_utc, quantity_min, rate_id)`, `media_refs` par
`sha256`, `public_media_refs`, `secondary_category_keys`, `expected_withdrawals` et `identity_registry`
par clé. Ces ordres rendent les octets uniques pour un même contenu.

Absents **par construction** (clé inconnue = refus) : BUY, marge, `price_public` de l'Extracteur, fournisseur,
PUID, SKU, UUID Item, Observations, URLs sources, motifs privés détaillés. `projections/adapters/fake_site_catalog.py`
(UUID Item comme clé, `price_public`) est un **contre-exemple**, pas une source de ce DTO.

### 8.2 Étapes de validation (ordre normatif, arrêt à la première étape qui produit un code)

| # | Étape | Codes | Où (opération §9) |
|---|---|---|---|
| 1 | `parse` | `PAYLOAD_MALFORMED` | STAGE |
| 1b | `canonical` (§4, octets = forme canonique) | `INTEGRITY_MISMATCH` | STAGE |
| 2 | `version` | `SCHEMA_UNSUPPORTED` | STAGE |
| 3 | `shape` (types, formats, clés exactes) | `SNAPSHOT_INVALID` (un seul code ; `detail.rules` = `[règle]`, la première en échec) | STAGE |
| 4 | `semantic` (§8.3) | **tous** les codes des règles en échec, triés ; `detail.rules` = règles nommées derrière `SNAPSHOT_INVALID` | STAGE |
| 5 | `integrity` | `INTEGRITY_MISMATCH` (`payload_sha256`, `expected_withdrawals_digest`) et/ou `MANIFEST_COUNTS_MISMATCH` | STAGE |
| 6 | `signature` (§7) | `SIGNATURE_INVALID` | STAGE |
| 7 | `sequence` (§9.2) | `STALE_SEQUENCE`, `SEQUENCE_COLLISION`, ou replay exact | STAGE |
| 8 | `media` (§8.5) | `MEDIA_MISSING`, `MEDIA_HASH_MISMATCH`, `MEDIA_TYPE_REJECTED` | VERIFY_MEDIA |
| 9 | `identity` vs génération ACTIVE (registre append-only : tombstone conservée, `superseded_by` immuable, `RETIRED` terminal, aucune tombstone republiée) | `IDENTITY_CONFLICT` | ACTIVATE |
| 10 | `coverage` (arithmétique) | `COVERAGE_UNPROVEN` | ACTIVATE |
| 11 | `hold` (horloge, base, delta) | `STAGE_HOLD` (issue `STAGE_HOLD`, `detail.hold_reason`) | ACTIVATE |
| 12 | `safety` à l'instant d'activation | `CATALOG_UNSAFE` | ACTIVATE |

Un receiver réel peut répartir ces étapes entre requêtes, mais **pas** changer leur ordre ni leurs codes.

**Diagnostic (revue R-14).** Le résultat porte `detail` : `{"rules": [...]}` dès que `SNAPSHOT_INVALID` est
émis (liste triée de noms de règles, jamais vide) ou qu'un code nommé porte sa règle (`item_without_window`,
`media_ref_unknown`, `family_without_items`, `category_unknown`, `manifest_counts_mismatch`, et
`key_id_duplicate` pour un `SIGNATURE_INVALID` dû à un `key_id` en double), `{"hold_reason": ...}` avec `STAGE_HOLD`, `{}` sinon. Les noms
de règles de forme suivent l'ordre de contrôle de `snapshot.py`/`snapshot.ts` (ex. `envelope.keys`, `item.keys`,
`window.unit_amount`, `window.tax_basis_or_status`, `family.description_short`) ; ceux de l'étape sémantique sont
`categories.order`, `categories.cycle`, `family.secondary_category_keys`, `families.order`, `families.slug_unique`,
`items.order`, `family.axes_unique`, `item.axes_match_family`, `family.combination_unique`, `media_refs.order`,
`item.public_media_refs_order`, `media_refs.orphan`, `windows.order`, `windows.rate_id_unique`, `registry.order`,
`withdrawals.order`. Chaque oracle `SNAPSHOT_INVALID` des fixtures déclare sa règle (`expect.detail.rules`).
Le mandat de correction parlait de `detail.rule` ; une liste est retenue parce que l'étape sémantique peut en
déclencher plusieurs.

### 8.3 Règles sémantiques (étape 4)

- `IDENTITY_CONFLICT` : `public_family_key` ou `public_item_key` en double ; clé du registre aussi publiée ;
  `superseded_by` pointant vers une clé du registre (chaînes interdites) ; retrait motivé
  `SUPERSEDED`/`RETIRED` sans l'entrée de registre correspondante, ou entrée de registre pour un retrait d'autre motif.
- `CATEGORY_UNKNOWN` : catégorie parente, primaire ou secondaire absente de `categories`.
- `FAMILY_WITHOUT_ITEMS` : Famille publiée sans Item.
- `SELL_MISSING` : Item sans aucune fenêtre (`detail.rules: item_without_window`), ou fenêtres présentes mais aucune
  ne couvre `as_of_utc`.
- `MEDIA_MISSING` : image Famille ou média d'Item absent de `media_refs` (`detail.rules: media_ref_unknown`) ; à
  l'étape 8, le même code signale des octets non reçus.

**Cycle de correction 2 (décision d'orchestration, finding C1-01) :** les codes nommés par le document d'autorité
C0 priment sur ceux introduits par BC0 pour la même condition — `ITEM_WITHOUT_WINDOW` et `MEDIA_REF_UNKNOWN`
(introduits au cycle 1, jamais gelés) sont retirés au profit de `SELL_MISSING` et `MEDIA_MISSING` ; la règle
précise reste lisible dans `detail.rules`. `MANIFEST_COUNTS_MISMATCH`, `FAMILY_WITHOUT_ITEMS` et
`CATEGORY_UNKNOWN` (conditions non nommées par l'autorité) sont conservés, avec leur règle dans `detail.rules`.
- `SNAPSHOT_INVALID` + `detail.rules` : ordres non respectés, slugs dupliqués, `rate_id` dupliqué, cycle de
  catégories, secondaire = primaire, axes d'un Item ≠ axes de sa Famille, combinaison d'axes dupliquée, média
  déclaré jamais référencé.
- `PRICE_WINDOW_OVERLAP` : deux fenêtres du même Item se recouvrent en temps **et** en quantité.
- `MEDIA_TYPE_REJECTED` : `mime` hors `image/png`, `image/jpeg`, `image/webp`.

Variantes (GMCE/ESUNNY) : seules les combinaisons **explicitement admises** sont des Items publiés ; une
combinaison interdite n'a pas d'Item (ni de clé) ; le SITE ne construit jamais de produit cartésien et
refuse `INVALID_VARIANT` toute combinaison qui n'est pas exactement celle de la clé. Un brouillon/fanout a
une clé (ID-T14) mais reste `NON_READY`, absent du payload.

### 8.4 Couverture FULL (D8)

**Le hash, la signature et `manifest_counts` ne prouvent pas la complétude.** Deux gardes :

1. **Factory, avant envoi** — `check_source_coverage(manifest, snapshot)` sur le manifeste privé
   `c0.private_coverage_manifest.v1` = `{manifest_version, scope_key, as_of_utc, entries:[{public_item_key,
   partition: READY|NON_READY|EXCLUDED|UNKNOWN, reason}]}` (motif obligatoire hors READY, interdit pour
   READY ; entrées triées, uniques) issu d'une capture **indépendante** du tableau `families[]`.
   `COVERAGE_PROVEN` seulement si `source_coverage_digest` = digest du manifeste, `scope_key`/`as_of_utc`
   identiques, aucun `UNKNOWN`, comptes par partition = comptes du snapshot, univers = nombre d'entrées, et
   ensemble READY = ensemble des clés publiées ; sinon `COVERAGE_UNPROVEN`. Le manifeste ne quitte pas la
   Factory ; seul son digest est signé.
2. **SITE, à l'activation** — `check_coverage(previous_active, snapshot, policy, now_utc)` ; `now_utc` est
   **l'horloge serveur du SITE** au moment de la décision (jamais une valeur fournie par le producteur ni le client) :
   - `unknown_count ≠ 0`, `source_universe_count ≠ ready + non_ready + explicit_exclusion`, ou
     `ready_count ≠ manifest_counts.items` → `COVERAGE_UNPROVEN` ;
   - `as_of_utc > now_utc + 300 s` → `STAGE_HOLD`, `hold_reason: AS_OF_IN_FUTURE` (revue R-07 : une capture
     datée dans le futur bloquerait ensuite toute génération réelle via la règle « `as_of` antérieur à l'ACTIVE » ;
     tolérance d'horloge fixée à 300 s ; `F_FULL_CORRUPT.as_of_in_future`, `as_of_at_tolerance_edge`) ;
   - `previous_catalogue_sequence`/`previous_payload_sha256` ≠ génération ACTIVE → `STAGE_HOLD`, `BASE_MISMATCH` ;
     base ou retraits déclarés sans génération ACTIVE → `STAGE_HOLD`, `NO_ACTIVE_BASE` ;
   - `clés_READY(ACTIVE) \ clés_READY(nouveau) ≠ clés(expected_withdrawals)` (égalité **exacte**) → `STAGE_HOLD`,
     `UNEXPLAINED_WITHDRAWALS` ;
   - **aucun plafond chiffré de retraits** (amendement du 19/12/2026, décision de l'Owner, #130 7865216592 ; il remplace la garde
     d'anomalie de la revue R-11, `RELEASE_REQUIRED`, qui n'est plus produit) : des retraits déclarés dont les clés concordent exactement
     sont activés, quel que soit leur nombre ou leur proportion. Aucun autre seuil ne le remplace. Le paramètre `policy`
     (`{max_withdrawals_without_release, released_expected_withdrawals_digest}`) reste **accepté et contrôlé en forme** par
     `evaluate_publication`, pour ne pas changer la signature des jumeaux Python et TypeScript : **il n'a aucun effet**. Un receiver
     n'exige plus de configuration de retrait ; il peut passer les deux valeurs à `null`, dans tous les environnements.
     Restent : les causes d'attente ci-dessus, l'intégrité, le manifeste privé côté Factory et l'ACK. Une panne n'est jamais un retrait :
     un document illisible ou incomplet est refusé, et un retrait non déclaré reste en attente.

Motifs de retrait (classes publiques grossières, détail privé dans le manifeste) : `NOT_READY_SELL_MISSING`,
`NOT_READY_MEDIA`, `NOT_READY_CONTENT`, `NOT_READY_CATEGORY`, `EXPLICIT_EXCLUSION`, `COMMERCIAL_WITHDRAWAL`,
`SUPERSEDED`, `RETIRED`. Un FULL **auto-cohérent mais amputé** (`F_FULL_CORRUPT.full_amputated_self_consistent`)
est `STAGE_HOLD` parce que ses retraits ne sont pas expliqués — son hash, sa signature et ses comptes sont justes —
et `COVERAGE_UNPROVEN` côté Factory face à la vraie capture (`producer_amputated_unproven`). Un retrait
légitime listé (`legit_withdrawals_listed`) est activé. Les clés `SUPERSEDED`/`RETIRED` ne font pas partie
de l'univers vendable.

### 8.5 Médias

`media_refs[] = {sha256, mime, size}` porte sur les **octets dérivés publics** effectivement servis. À
VERIFY_MEDIA, pour chaque référence : octets absents du stockage → `MEDIA_MISSING` ; `sha256(octets) ≠ sha256`
ou `len ≠ size` → `MEDIA_HASH_MISMATCH` ; signature binaire incohérente avec `mime` (PNG `89 50 4E 47 0D 0A 1A 0A`,
JPEG `FF D8 FF`, WebP `RIFF....WEBP`) → `MEDIA_TYPE_REJECTED`. Taille 1 o … 20 MiB. Aucune URL source,
aucune IP privée : le transport des octets (push, pull) est `DEFERRED_FOR_PROD`, le contrat ne fige que
l'adressage par SHA.

### 8.6 Fenêtres SELL

Le montant est **le SELL de l'Offer préférée** déjà résolu par la Factory (couche URGENCE > PROMO > BASE),
précompilé en calendrier ; le SITE **sélectionne** (`select_price`), ne calcule jamais. Sélection : fenêtres de
l'Item avec `from ≤ instant < until` et `min ≤ qty ≤ max` ; 0 → `PRICE_WINDOW_UNAVAILABLE` (commande refusée,
devis non chiffré possible) ; >1 → `PRICE_WINDOW_OVERLAP` (défensif). Fixtures DST Europe/Paris 2026 :
`2026-03-28T23:00:00Z` (= 29/03 00:00 CET), bascule `2026-03-29T01:00:00Z`, fin `2026-03-29T22:00:00Z` (= 30/03
00:00 CEST) ; `2026-10-24T22:00:00Z` (= 25/10 00:00 CEST), bascule `2026-10-25T01:00:00Z`, fin
`2026-10-25T23:00:00Z` (= 26/10 00:00 CET). La conversion Paris→UTC est faite **en amont** par la Factory.

## 9. `site_activation.v1`

### 9.1 Opérations

| Opération | Résultat | Refus |
|---|---|---|
| STAGE | étapes 1–7 ; état `STAGED` lié à `(publication_id, catalogue_sequence, payload_sha256)` ; **pas** d'ACK | §8.2 |
| VERIFY_MEDIA | étape 8 | `MEDIA_*` ; ancienne génération maintenue |
| ACTIVATE | étapes 9–12 puis, **sous transaction et verrou du pointeur ACTIVE**, bascule ; ACK **après commit durable** | `IDENTITY_CONFLICT`, `COVERAGE_UNPROVEN`, `STAGE_HOLD`, `CATALOG_UNSAFE` |
| REPLAY | même `catalogue_sequence` **et** même `payload_sha256` que l'ACTIVE → **le même ACK stocké**, aucun second effet | même seq / autre SHA → `SEQUENCE_COLLISION` ; seq inférieure → `STALE_SEQUENCE` |
| ROLL_FORWARD | restauration = **nouvelle** séquence supérieure, revalidée entièrement (couverture contre l'ACTIVE) | `as_of_utc` antérieur à l'ACTIVE, ou Item dont toutes les fenêtres sont expirées à l'instant d'activation → `CATALOG_UNSAFE`. Jamais de re-pointage vers une ancienne génération |

### 9.2 Séquence

`catalogue_sequence` est monotone, globale et durable (attribuée transactionnellement par la Factory).
Réémettre une Projection reproduit **exactement** octets, hash et séquence (pas de reconstruction à l'horloge).

### 9.3 ACK

```text
{ contract_version:"site_activation.v1", outcome:"ACTIVATED", publication_id, projection_id,
  catalogue_sequence, payload_sha256, scope_key, active_digest, activated_at_utc, key_id, signature }
```

Seul `ACTIVATED` est un ACK durable et signé. `REJECTED`/`STAGE_HOLD` sont des réponses de protocole
non signées `{accepted:false, outcome, error_codes}`. `verify_ack` (Factory) : forme exacte et types stricts
(`catalogue_sequence` entier ≥ 1 — un booléen n'est jamais un entier, dans les deux langages —, jetons,
SHA-256, `activated_at_utc` au format §6 ; revue R-04) sinon `INTEGRITY_MISMATCH`, signature `activation_ack` sinon `SIGNATURE_INVALID`, champs = publication et
`active_digest` recalculé sinon `INTEGRITY_MISMATCH`. `Projection.status=QUEUED` n'est jamais un ACK.

## 10. `site_business.v1`

### 10.1 `PriceSelection` — `select_price(generation, public_item_key, variant_axes, quantity, instant_utc)`

`generation = {snapshot, status: ACTIVE|UNSAFE}` (génération ACTIVE durable, jamais le cache). Ordre :
`UNSAFE` → `CATALOG_UNSAFE` ; entrées mal formées → `INVALID_DATA` ; clé `SUPERSEDED` → `ITEM_SUPERSEDED`
(+ `superseded_by: {clé: canonique}`) ; `RETIRED` → `ITEM_RETIRED` ; absente → `ITEM_NOT_PUBLISHED` ;
axes ≠ axes de la clé → `INVALID_VARIANT` ; puis §8.6. Sortie : `{catalogue_sequence, public_item_key,
variant_axes, quantity, instant_utc, rate_id, unit_amount, currency, tax_basis_or_status,
offer_price_version_public, valid_until_utc}`.

### 10.2 `QuoteRequestSubmit`

```text
{ contract_version:"site_business.v1", kind:"quote_request", idempotency_key,
  catalogue_sequence:int|null, contact:{organisation_name|null, contact_name, email, phone|null},
  message:text|null, lines:[{public_item_key, variant_axes, quantity, displayed:{rate_id, unit_amount}|null}] }
```

`organisation_name` : texte de 200 au plus, ou `null` pour un particulier (amendement du 19/12, Q18-038) ; la clé reste, un texte vide ou
fait d'espaces est refusé. Le contrat ne lie pas ce champ au type de client. Le caractère obligatoire du téléphone est contrôlé par le
SITE, pas par ce contrat (`phone|null` inchangé).

1 à 200 lignes. **Une ligne par `(public_item_key, variant_axes)` ; le palier est sélectionné sur la quantité de la ligne ;
toute ligne en double est refusée `DUPLICATE_LINE`** (revue R-01 : empêche de scinder 10 unités en 5 + 5 ou en
10 × 1 pour rester sur le palier 1–9). Deux lignes de même clé mais d'axes différents ne sont pas un doublon : la
ligne aux axes étrangers est refusée `INVALID_VARIANT`. `displayed` non nul exige `catalogue_sequence`. Ordre : parse → version
(`SCHEMA_UNSUPPORTED`) → forme (`INVALID_DATA`) → doublons (`DUPLICATE_LINE`) → idempotence → génération (prix affiché et `UNSAFE` →
`CATALOG_UNSAFE` ; prix affiché et séquence ≠ ACTIVE → `CATALOG_CHANGED`) → lignes (codes réunis :
`ITEM_*`, `INVALID_VARIANT`, `PRICE_WINDOW_OVERLAP`, prix affiché ≠ sélection courante → `CATALOG_CHANGED`).
Une ligne sans prix affiché est reçue **non chiffrée** (`priced:false`), même sans fenêtre : jamais un ancien
montant reconduit. Résultat : `RECEIVED` + lignes + `request_fingerprint`.

### 10.3 `OrderSubmit`

```text
{ contract_version:"site_business.v1", kind:"order", idempotency_key, catalogue_sequence:int,
  contact:{...}, currency:"EUR", total_amount,
  lines:[{public_item_key, variant_axes, quantity, rate_id, unit_amount, line_total}] }
```

1 à 200 lignes. **Une ligne par `(public_item_key, variant_axes)` ; le palier est sélectionné sur la quantité de la ligne ;
toute ligne en double est refusée `DUPLICATE_LINE`** (revue R-01 : empêche de scinder 10 unités en 5 + 5 ou en
10 × 1 pour rester sur le palier 1–9). Deux lignes de même clé mais d'axes différents ne sont pas un doublon : la
ligne aux axes étrangers est refusée `INVALID_VARIANT`.

Ordre : parse → version → forme (`INVALID_DATA` ; toute clé de taxe, port, statut envoyée par le client est
inconnue donc refusée) → doublons (`DUPLICATE_LINE`) → idempotence → `UNSAFE` → `CATALOG_UNSAFE` → séquence ≠ ACTIVE → `CART_STALE` →
lignes re-sélectionnées **à l'instant serveur** (codes réunis : `ITEM_*`, `INVALID_VARIANT`,
`PRICE_WINDOW_UNAVAILABLE`, `PRICE_WINDOW_OVERLAP` ; `rate_id`/`unit_amount` ≠ sélection ou
`line_total ≠ unit_amount × quantity` → `PRICE_CHANGED`) ; `total_amount ≠ Σ line_total` → `PRICE_CHANGED`.
Résultat `RECEIVED` : lignes figées `{public_item_key, variant_axes, quantity, catalogue_sequence, rate_id,
unit_amount, currency, tax_basis_or_status, offer_price_version_public, line_total}`, `total_amount`
(somme exacte en centimes, sans taxe ni port), `request_fingerprint`. Statut durable initial `RECEIVED`
(`PENDING_REVIEW` possible ensuite) ; ni facturé, ni payé, ni livré.

### 10.4 Idempotence

Empreinte = `digest("prodes.c0.site_business.request.v1", requête sans idempotency_key, lines triées par
(public_item_key, octets canoniques de variant_axes))` : l'ordre des lignes ne fait **pas** partie de l'empreinte
(revue R-09, `F_QUOTE_ORDER.order_replay_lines_reordered`). Registre `[{kind, idempotency_key, request_fingerprint, receipt_ref}]`. Même `(kind, clé)` + même empreinte
→ `REPLAY_SAME_RECEIPT` (même `receipt_ref`, aucun nouvel objet ni événement) ; empreinte différente →
`DUPLICATE_KEY_DIFFERENT_PAYLOAD`. L'idempotence passe **avant** le contrôle de génération : un rejeu après
une nouvelle activation rend le reçu d'origine. Unicité en base, concurrence (deux POST simultanés → un objet),
transaction unique objet + lignes + outbox, réponse après commit : **à prouver par BC4** (non testable en C0).

### 10.5 Consultation — `lookup_receipt({ref, access_token}, records)`

Jeton absent (clé `access_token` omise), `null` ou vide → `UNAUTHORIZED` (revue R-13) ; référence inconnue **ou** jeton faux → `NOT_FOUND` (même réponse :
aucune fuite sur une référence prévisible). Le jeton est comparé par empreinte SHA-256 en temps constant.

## 11. `site_events.v1`

### 11.1 Enveloppe

```text
{ contract_version:"site_events.v1", event_id, event_type:"quote.requested"|"order.received",
  event_version:1, created_at_utc, object_ref, idempotency_key, catalogue_sequence:int|null,
  payload, payload_digest }
```

- `quote.requested` : `payload = {quote_ref (= object_ref), lines:[{public_item_key, variant_axes, quantity,
  rate_id|null, unit_amount|null}]}` ; `catalogue_sequence` requis si une ligne est chiffrée.
- `order.received` : `payload = {order_ref (= object_ref), status: RECEIVED|PENDING_REVIEW, currency:"EUR",
  total_amount, lines:[{public_item_key, variant_axes, quantity, rate_id, unit_amount, currency,
  tax_basis_or_status, line_total}]}`, totaux exacts ; `catalogue_sequence` requis.
- Même règle de lignes que §10 : une ligne par `(public_item_key, variant_axes)`, doublon → `DUPLICATE_LINE`
  (vérifié après la forme du payload, avant `payload_digest`).
- **Aucune donnée personnelle** dans `payload` (clé inconnue → `EVENT_PAYLOAD_INVALID`) ; l'accès aux
  coordonnées passe par une route scopée distincte (`DEFERRED_FOR_PROD`).
- **Pas de lookup catalogue** : un événement est un fait ; une clé depuis `SUPERSEDED` reste la clé d'origine
  (`F_IDENTITY.event_keeps_original_key`).

### 11.2 Consommation — `validate_event(event_bytes, consumed)`

Ordre : parse → octets canoniques (`INTEGRITY_MISMATCH`, §4) → objet → version (`SCHEMA_UNSUPPORTED`) → enveloppe (`EVENT_PAYLOAD_INVALID`) → type
(`EVENT_TYPE_UNKNOWN`) → `event_version ≠ 1` (`SCHEMA_UNSUPPORTED`) → payload (`EVENT_PAYLOAD_INVALID`) →
doublons de lignes (`DUPLICATE_LINE`) → `payload_digest` (`INTEGRITY_MISMATCH`) → dédoublonnage contre `consumed = [{event_id, idempotency_key,
event_type, payload_digest}]` : même clé + même type + même digest → `DUPLICATE_NOOP` (accepté, code
`EVENT_DUPLICATE_NOOP`, ACK permis, aucun effet), sinon même clé ou même `event_id` → `EVENT_IDEMPOTENCY_CONFLICT`
(non acquitté). Sinon `APPLY` avec l'enregistrement à persister. La Factory persiste puis ACK **après** sa
propre transaction ; un ACK perdu ramène l'événement, reconnu `DUPLICATE_NOOP`.

### 11.3 Lecture — `validate_poll_request({credential_key_id, cursor|null, limit}, keyring, issued_cursors)`

Credential sans scope `site_events.read` (publication, ACK, inconnu, `RETIRED`) → `EVENT_UNAUTHORIZED` ;
`limit` hors `1…500` ou curseur jamais émis par le SITE → `CURSOR_INVALID`. Polling **sortant** depuis la Factory.

### 11.4 Réconciliation avec le seam existant `integrations/site_events.py` (C42)

| Aspect | Seam Factory actuel (`future_seams_v1.md` §4) | `site_events.v1` | Décision |
|---|---|---|---|
| Enveloppe | 6 clés : `event_id, event_type, occurred_at, payload_version, payload, idempotency_key` | 10 clés dont `contract_version`, `event_version`, `created_at_utc`, `object_ref`, `catalogue_sequence`, `payload_digest` | **Version explicite nouvelle**, pas une extension |
| Clé produit | `public_item_key` = **UUID Item** | `PI-…` opaque (#25) | Même nom, sens différent → une compatibilité « douce » serait une contradiction silencieuse |
| Heure | ISO 8601 avec offset | UTC `Z` seulement | — |
| Idempotence | même clé + même contenu → `replayed` ; autre contenu → `EVENT_IDEMPOTENCY_CONFLICT` | identique (`EVENT_DUPLICATE_NOOP` / `EVENT_IDEMPOTENCY_CONFLICT`) | Sémantique conservée |
| Codes | `EVENT_MALFORMED`, `EVENT_TYPE_UNKNOWN`, `EVENT_PAYLOAD_VERSION_UNSUPPORTED`, `EVENT_PAYLOAD_INVALID` | `EVENT_PAYLOAD_INVALID`, `EVENT_TYPE_UNKNOWN`, `SCHEMA_UNSUPPORTED`, `EVENT_PAYLOAD_INVALID` | Correspondance 1:1 documentée |

Effet croisé **fail-closed** : un événement seam (sans `contract_version`) est refusé ici `SCHEMA_UNSUPPORTED`
(`F_QUOTE_ORDER.event_legacy_seam_envelope`) ; un événement `site_events.v1` est refusé par le seam
(`EVENT_MALFORMED`, clés inconnues — lu dans le code, non exécuté ici). L'adaptation du consommateur Factory
(nouveau gestionnaire) relève de BC5/intégration ; `integrations/` n'est pas modifié par BC0.

## 12. Identité publique (#25)

Voir [`c0_public_identity_v1.md`](c0_public_identity_v1.md). Résumé normatif : `public_item_key` =
`^PI-[0-9A-HJKMNP-TV-Z]{9}$` avec contrôle par somme pondérée sur GF(2^5) (ex. `PI-000000Z9S`), `public_family_key` =
`^PF-…` ; opaques, attribuées par la Factory à la création (brouillon/fanout compris), jamais réattribuées ;
états `CANONICAL | SUPERSEDED(by) | RETIRED` ; le snapshot ne publie que des clés `CANONICAL` READY et porte
le registre des tombstones (append-only) ; `site_business.v1` refuse `ITEM_SUPERSEDED` (canonique indiquée) et
`ITEM_RETIRED`.

## 13. Table des erreurs

Effet : **R** = refus sans mutation ; **H** = mise en attente (pas d'activation, ancienne génération servie,
résolution traçable) ; **N** = accepté sans effet (no-op). HTTP indicatif seulement.

<!-- C0_ERROR_TABLE_START -->
| Code | Couche | Condition | Effet | HTTP indicatif |
|---|---|---|---|---|
| `PAYLOAD_MALFORMED` | snapshot, business, events | octets non conformes à §4 (UTF-8, BOM, flottant, entier hors plage, clé dupliquée, surrogate, profondeur, taille) | R | 400 |
| `SCHEMA_UNSUPPORTED` | snapshot, business, events | `contract_version` absente/inconnue ; `event_version ≠ 1` | R | 400 / 415 |
| `SNAPSHOT_INVALID` | snapshot | forme, format, clé inconnue, ordre ou règle §8.3 non nommée ; `detail.rules` obligatoire | R | 422 |
| `INTEGRITY_MISMATCH` | snapshot, activation, events | octets ≠ forme canonique (§4), `payload_sha256`, `expected_withdrawals_digest`, `payload_digest` ou ACK incohérents | R | 422 |
| `MANIFEST_COUNTS_MISMATCH` | snapshot | `manifest_counts` ≠ nombres réels de familles, Items, médias (document tronqué ou incohérent, même signé) ; `detail.rules: manifest_counts_mismatch` | R | 422 |
| `FAMILY_WITHOUT_ITEMS` | snapshot | Famille publiée sans Item ; `detail.rules: family_without_items` | R | 422 |
| `CATEGORY_UNKNOWN` | snapshot | catégorie parente, primaire ou secondaire non déclarée ; `detail.rules: category_unknown` | R | 422 |
| `SIGNATURE_INVALID` | snapshot, activation | clé inconnue/hors scope/`RETIRED`, signature absente ou fausse (publication ou ACK) | R | 401 |
| `IDENTITY_CONFLICT` | snapshot, activation | clé en double, tombstone publiée, chaîne d'alias, clé `RETIRED`/`SUPERSEDED` republiée, tombstone disparue | R | 409 |
| `PRICE_WINDOW_OVERLAP` | snapshot, business | deux fenêtres applicables au même Item/quantité/instant | R | 422 / 409 |
| `SELL_MISSING` | snapshot | Item READY sans aucune fenêtre SELL (`detail.rules: item_without_window`) ou dont aucune fenêtre ne couvre `as_of_utc` | R | 422 |
| `MEDIA_MISSING` | snapshot, activation | média référencé non déclaré dans `media_refs` (`detail.rules: media_ref_unknown`), ou octets d'un média déclaré non reçus | R (ancienne génération maintenue) | 422 |
| `MEDIA_HASH_MISMATCH` | activation | SHA-256 ou taille des octets reçus ≠ déclaration | R | 422 |
| `MEDIA_TYPE_REJECTED` | snapshot, activation | MIME hors liste ou signature binaire incohérente | R | 415 |
| `STALE_SEQUENCE` | activation | `catalogue_sequence` < ACTIVE | R | 409 |
| `SEQUENCE_COLLISION` | activation | même séquence que l'ACTIVE, autre SHA | R | 409 |
| `COVERAGE_UNPROVEN` | snapshot, activation | couverture non prouvée (Factory : manifeste ; SITE : `unknown_count`, partitions, `ready_count`) | R | 422 |
| `STAGE_HOLD` | activation | retraits non expliqués, base de delta ≠ ACTIVE, capture datée dans le futur | H | 202 |
| `CATALOG_UNSAFE` | activation, business | capture plus ancienne que l'ACTIVE, Item sans fenêtre future à l'activation, génération marquée `UNSAFE` | R | 409 / 503 |
| `INVALID_VARIANT` | business | axes ≠ axes de la clé (combinaison interdite ou étrangère) | R | 422 |
| `PRICE_WINDOW_UNAVAILABLE` | business | aucune fenêtre pour Item/quantité/instant serveur | R (devis non chiffré possible) | 409 |
| `CART_STALE` | business | commande sur une séquence ≠ ACTIVE | R, reconfirmation | 409 |
| `PRICE_CHANGED` | business | `rate_id`, `unit_amount`, `line_total` ou `total_amount` ≠ sélection serveur | R, reconfirmation | 409 |
| `CATALOG_CHANGED` | business | devis avec prix affichés sur une autre génération ou différents de la sélection | R, reconfirmation | 409 |
| `INVALID_DATA` | business | forme de requête, contact, clé inconnue (taxe/port/statut client), entrée de sélection invalide | R | 422 |
| `DB_WRITE_FAILED` | business | échec de persistance de l'objet/lignes/outbox — jamais `success:true` | R | 503 |
| `DUPLICATE_LINE` | business, events | deux lignes de même `(public_item_key, variant_axes)` dans une requête ou un événement | R | 422 |
| `DUPLICATE_KEY_DIFFERENT_PAYLOAD` | business | même `idempotency_key`, autre empreinte | R | 409 |
| `ITEM_SUPERSEDED` | business | clé `SUPERSEDED` ; la réponse donne la canonique | R | 409 |
| `ITEM_RETIRED` | business | clé `RETIRED` | R | 410 |
| `ITEM_NOT_PUBLISHED` | business | clé bien formée absente de la génération ACTIVE | R | 404 |
| `UNAUTHORIZED` | business | consultation sans jeton | R | 401 |
| `NOT_FOUND` | business | référence inconnue ou jeton faux (indiscernables) | R | 404 |
| `CURSOR_INVALID` | events | curseur non émis, `limit` hors bornes, requête mal formée | R | 400 |
| `EVENT_UNAUTHORIZED` | events | credential sans scope `site_events.read` | R | 401 / 403 |
| `EVENT_DUPLICATE_NOOP` | events | même clé, même type, même `payload_digest` déjà consommé | N (ACK permis) | 200 |
| `EVENT_PAYLOAD_INVALID` | events | enveloppe ou payload non conforme, PII, totaux faux | R (non acquitté) | 422 |
| `EVENT_TYPE_UNKNOWN` | events | type hors liste | R (reste côté SITE) | 422 |
| `EVENT_IDEMPOTENCY_CONFLICT` | events | même clé ou même `event_id`, autre contenu | R (rien remplacé) | 409 |
| `KEY_FORMAT_INVALID` | identity | pas une clé du format (casse, alphabet, longueur, séquence 0, type) | R | 400 |
| `KEY_NAMESPACE_MISMATCH` | identity | chaîne au format de l'autre espace (`PF-…` là où `PI-…` est attendu), contrôle non examiné | R | 400 |
| `KEY_CHECK_INVALID` | identity | caractère de contrôle faux | R | 400 |
<!-- C0_ERROR_TABLE_END -->

Codes ajoutés par BC0 (aucun retiré) : `PAYLOAD_MALFORMED`, `SNAPSHOT_INVALID`, `MANIFEST_COUNTS_MISMATCH`,
`FAMILY_WITHOUT_ITEMS`, `CATEGORY_UNKNOWN`, `DUPLICATE_LINE`, `IDENTITY_CONFLICT`,
`ITEM_NOT_PUBLISHED`, `EVENT_TYPE_UNKNOWN`, `EVENT_IDEMPOTENCY_CONFLICT` (repris du seam), `KEY_*`.
`DB_WRITE_FAILED` n'est émis par aucune fonction pure : `NOT_TESTABLE_IN_C0`.

## 14. Fixtures et oracles

`c0/fixtures/cases/<SCÉNARIO>/<cas>.json` nomme une fonction et ses entrées ; `VERDICTS.json` déclare
`{accepted, outcome, error_codes, notes, expect}` **à la main** dans `c0/tools/generate_fixtures.py` ;
`EXPECTED_DIGESTS.json` est calculé (médias, octets canoniques de chaque document, SHA-256 du résultat
canonique de chaque cas). Toutes les données sont synthétiques `STAGING_FIXTURE`, sans fournisseur réel,
BUY, marge ni `price_public`. Les médias sont de vrais PNG (deflate *stored*, octets indépendants de zlib).

| Scénario (D11) | Couvre |
|---|---|
| `F_SIMPLE_READY` | 1re activation, replay ACK (CE-T09, ID-T02), rotation `VERIFY_ONLY`, signatures fausse/retirée/hors scope/absente, version inconnue, fuite `price_public`/BUY, description vide, octets dupliqués/flottants, `verify_ack` (valide, forgé Factory, autre séquence), couverture producteur |
| `F_GMCE_VARIANTS` | 2 axes, variantes explicites, brouillon avec clé non publié (ID-T14), axe manquant, combinaison dupliquée, statut DRAFT |
| `F_ESUNNY_FORBIDDEN` | combinaison interdite sans Item, `INVALID_VARIANT` en sélection et commande, produit cartésien refusé côté producteur |
| `F_A_B_OFFERS` | B préférée sans SELL → NON_READY + retrait classé, pas de repli A (CE-T15), Item sans SELL, retrait silencieux, retour de 301 avec même clé (ID-T07) |
| `F_SELL_WINDOWS` | paliers 1–9/10–19/20+, promos aux deux bornes DST 2026, expiration hors ligne (CE-T13), fenêtre future, recouvrement, TTC, échelle, offset, fraction |
| `F_FULL_CORRUPT` | hash faux, corps altéré, comptes, digest de retraits, média manquant/SHA faux/type, collision et seq périmée (CE-T10), replay, **FULL amputé auto-cohérent** (CE-T06), retrait massif inexpliqué, retraits listés > politique (hold puis libération), `unknown_count`, partitions, base de delta, roll-forward ancien (CE-T14), prix expirés, première génération avec retraits |
| `F_QUOTE_ORDER` | commande valide, double POST même clé (CE-T03, partie contrat), même clé autre payload, montant falsifié et palier franchi (CE-T16), totaux, variante, fenêtre future, génération périmée (CE-T12), `UNSAFE`, expiration, borne promo DST, Item non publié, flottant, e-mail, taxe client, version ; devis chiffré/non chiffré/rejeu/conflit/périmé/prix changé/`UNSAFE` ; consultation ; événements (rejeu après ACK perdu CE-T18, nouvel `event_id`, conflit, digest, type, version, PII, seam legacy, totaux) ; polling (scopes CE-T19, curseurs) |
| `F_IDENTITY` | vecteurs de clés (ID-T01), deux générations même clé malgré slug/famille (ID-T11, ID-T08), clé régénérée retenue, tombstones (ID-T09 côté DTO), clé retirée réutilisée refusée et nouvelle clé pour nouveau produit (ID-T12), doublon, `PF-` à la place de `PI-`, contrôle faux, registre/publication, sélection et commande sur clés retirées/supplantées, événement conservant la clé d'origine |
| Cycle de correction 1 (revue BC0) | `DUPLICATE_LINE` commande/devis/événements (R-01), trousseau invalide (R-02), alias re-pointé / RETIRED→SUPERSEDED / chaîne / SUPERSEDED→RETIRED (R-03), ACK typé (R-04), octets non canoniques (R-05), `event_version` 0 et −1 (R-06), `as_of` futur et bord de tolérance (R-07), vecteurs GF(32) dont `PI-000000Z0W` (R-08), lignes réordonnées (R-09), total de ligne / base SHA / entrée UNKNOWN (R-10), clé `access_token` absente (R-13), codes nommés `FAMILY_WITHOUT_ITEMS`, `CATEGORY_UNKNOWN` et `detail.rules` (R-14 ; cycle 2 : Item sans fenêtre → `SELL_MISSING`, média non déclaré → `MEDIA_MISSING`) |
| `C_CANONICAL` | (hors D11) octets canoniques : NFC, ordre par point de code, échappements, profondeur, et 13 refus de lecture stricte |

## 15. `DEFERRED_FOR_PROD` (comportement fail-closed d'ici là)

| Sujet | Comportement v1 |
|---|---|
| Secrets réels, stockage, rotation opérationnelle, HMAC → signature asymétrique (Ed25519) pour que la Factory ne puisse techniquement pas forger d'ACK | Secrets de test seulement ; sans entrée de trousseau **valide** (§7 : unique, scope et statut connus, secret ≥ 32 octets) `ACTIVE`/`VERIFY_ONLY` du bon scope : `SIGNATURE_INVALID` |
| Plafond de retraits | Aucun (§8.4, amendement du 19/12) : plus de seuil à calibrer |
| Transport HTTPS, en-têtes exacts, limites de débit, anti-rejeu horodaté | Seuls octets, digests et signatures sont figés ; replay exact = même ACK |
| Transport des médias (push/pull, CDN, rétention) | Activation impossible sans octets vérifiés |
| Receiver PRODUCTION refusant `data_label: STAGING_FIXTURE` | Un receiver de production DOIT refuser (`SNAPSHOT_INVALID`) ; non implémenté dans les fonctions pures (paramètre d'environnement) |
| Routes scopées d'accès aux coordonnées client depuis la Factory | Aucune PII dans les événements |
| Taille réelle d'un FULL 2–3k Items, FULL vs delta (K11/CE-T20) | FULL seul ; plafond 128 MiB (relevé de 32 MiB, accord de l'Owner : « oui, le quadruple », 49e série, #130 ; cercle 9, 9.6 : le catalogue complet de MW-01, 44 738 produits pour 8 986 familles, pèserait environ 68 Mio) |
| TVA, TTC, port, écoparticipation, arrondis | Non calculés, non acceptés ; `TTC` refusé |
| Version Unicode de la normalisation NFC (Python 3.11.8 = 14.0.0, Node 22.23.1 = 17.0) | Producteur et consommateur épinglent la même version ; sinon refus `INTEGRITY_MISMATCH` à l'étape `canonical` (fail-closed, divergence non réparée) |
| Clés publiques non séquentielles (permutation) | Voir identité : séquentiel admis en v1 |

## 16. `REQUIRES_OWNER_DECISION` (non bloquant pour le gel technique)

1. Règle d'arrondi d'un SELL Calculateur à plus de 2 décimales (v1 : non publiable, jamais arrondi).
2. Règles fiscales et de port avant toute commande chiffrée en production (v1 : `HT`/`UNQUALIFIED` transportés, rien calculé).
3. Sémantique d'affichage client de l'identifiant (`PI-…` affiché tel quel par défaut) et tout format à signification métier.
4. ~~Seuil de garde d'anomalie de retraits en production~~ : tranché le 19/12, aucun plafond (§8.4).
5. **PROMO et paliers (revue R-15)** : dans `F_SELL_WINDOWS`, la PROMO ne couvre que le palier 1–9 ; pendant la
   promo, 9 unités coûtent 10,50 €/u et 10 unités 11,00 €/u (inversion de palier). Le contrat se borne à
   sélectionner ce que la Factory précompile (§8.6) ; savoir si une PROMO doit couvrir tous les paliers (ou ne
   jamais rendre un palier supérieur plus cher) est une question métier. Fixture laissée telle quelle.

## 17. Ce que ce contrat et ses tests ne prouvent pas

Concurrence, transactions, verrous, unicité en base, crash entre staging et commit, ACK après commit réel,
cache Next, navigateur, HTTP, polling 48 h, allocation PostgreSQL des clés, backfill, matching (ID-T03–T06,
T09 hors DTO, T10, T13) : **NOT_TESTED** ici, à prouver par L3a/L4a/BC2/BC4/BC5. Les fixtures sont
synthétiques ; aucun résultat ne vaut `INTEGRATED_REAL`.
