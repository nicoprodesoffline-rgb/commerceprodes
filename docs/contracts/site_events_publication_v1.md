# Avenant — ce que le site a mis de côté à la lecture (`site_events.publication.v1`)

Règle : un produit non conforme ne bloque pas la mise à jour du site. On envoie et on affiche ce qui fonctionne, on met
de côté le reste, et on le dit. Ce texte est le même dans `docs/contracts/` de la Factory et du site.

## 1. Qui écarte quoi

| Moment | Qui | Où c'est dit |
|---|---|---|
| Avant signature | la Factory (cas normal) | rapport `set_aside` de la publication |
| À la lecture, après l'accusé | le site (doit rester l'exception) | **le présent événement** |

C0 (`site_snapshot.v1`/`v2`, accusé signé, `site_events.v1` et `.v2`) ne change pas d'un octet.
Contrat posé à côté, comme `site_events.v2` à côté de v1. Même flux, même clé `site_events.read`, même accusé de lecture.

## 2. La liste unique des règles

La liste EST le contrôle de forme de `site_snapshot.v1` : `c0/python/c0_contracts/snapshot.py` (`_shape`) et son jumeau
`c0/ts/src/snapshot.ts` (`shapeProblem`), mêmes noms et même ordre. **Aucune deuxième liste n'est écrite.**
La Factory l'applique avant envoi (`site_v1_view` puis `shape_problem`), en plus des règles C0 v2, de la garde des
caractères et des identifiants internes : elle est donc au moins aussi stricte que le site.

| Niveau | Règles (`rule`) | Effet à la lecture |
|---|---|---|
| Famille | `family.*`, `item.*`, `window.*` | la famille ENTIÈRE est écartée. Jamais une ligne ni un prix seul |
| Image | `media.keys`, `media.sha256`, `media.mime`, `media.size` | chaque famille qui référence l'image est écartée |
| Document | `envelope.*`, `coverage.*`, `categories`, `category.*`, `families`, `media_refs`, `manifest_counts.keys`, `identity_registry`, `registry.*`, version inconnue, plus aucune famille | toute la génération reste refusée ; **pas d'événement** |

- Une image fautive que personne ne référence : ignorée, notée au journal du site, absente de la liste.
- Taille des originaux : quand le site aura son changement L1 (un original qui a des dérivés n'est plus jugé sur sa
  taille), la Factory reste plus stricte. Elle ne s'assouplit qu'après la pose du site, par un changement séparé.
- Ajouter ou changer une règle de forme = changer les deux validateurs et le jeu d'essai commun, dans le même lot.

## 3. L'événement

Enveloppe aux dix clés habituelles, mêmes octets canoniques.

```text
{ contract_version: "site_events.publication.v1",
  event_id, event_type: "catalogue.set_aside", event_version: 1, created_at_utc,
  object_ref: "s<catalogue_sequence>.<32 premiers hex de list_sha256>.<part>",
  idempotency_key: "catalogue.set_aside:<object_ref>",
  catalogue_sequence: <entier, la génération lue>,
  payload, payload_digest }

payload = { payload_sha256: <hex64 de la génération lue>,
            list_sha256: <hex64 de la liste complète>,
            part: 1…parts, parts: >= 1,
            total_families: <entier, sur toute la liste>,
            entries: [ { family_key: <public_family_key> | null,
                         public_item_keys: [ … ],
                         rule: <nom du tableau du §2> } ] }
```

- `payload_digest = digest("prodes.site_events.publication.v1.payload", payload)`.
- `list_sha256 = digest("prodes.site_events.publication.v1.list", entrées complètes, toutes parties réunies)`.
- **Une entrée par famille** ; `rule` = la première règle en échec pour elle. Ordre : `family_key` croissant, `null` en dernier.
- `public_item_keys` : triées, uniques, seulement celles qui sont lisibles. `family_key = null` seulement si la clé de
  famille est elle-même illisible.
- **Aucune valeur fautive, aucun nom, aucun prix** dans l'événement : des clés publiques et un nom de règle.
- **Liste vide envoyée aussi** (`entries: []`, `parts: 1`) : sans cela, « rien d'écarté » et « pas lu » se confondent.
- L'événement canonique ENTIER, enveloppe comprise, fait au plus 256 KiB (262 144 octets) : la liste se coupe entre deux
  familles en `parts` parties.
- Une seule émission par contenu : le payload ne porte aucune heure, une relecture redonne les mêmes octets
  (`EVENT_DUPLICATE_NOOP`). Si le code du site change et lit la même génération autrement, `list_sha256` change :
  nouvel événement, pas de conflit.

Refus du validateur : codes de `site_events.v2`, avec les règles nommées `envelope_shape`, `payload_shape`,
`entry_shape`, `entries_order`, `parts`.

## 4. Ce que fait le site

1. À la lecture d'une génération active, écarter selon le §2 et servir le reste.
2. Une famille écartée est **indisponible**, jamais « retirée » : ses identités restent, aucun panier ni devis passé n'est
   réécrit. Un article écarté présent dans un panier n'est pas commandable.
3. Écrire la liste dans la boîte d'envoi des événements (`site_outbox_event`), depuis le chemin de lecture (pas à
   l'activation : la lecture couvre aussi « même génération, code du site changé »). Le `payload_sha256` de la génération
   active y est connu. Trois conditions :
   - une fois par processus et par `(catalogue_sequence, list_sha256)`, en `INSERT … ON CONFLICT DO NOTHING` : des
     lectures simultanées ne font qu'un événement par partie ;
   - un échec d'écriture ne bloque JAMAIS l'affichage : noté au journal, réessayé à une lecture suivante ;
   - jamais à chaque requête.

## 5. Ce que fait la Factory

1. Lire, valider, enregistrer, accuser réception comme tout événement.
2. L'écran de la publication concernée (appariée par `catalogue_sequence` ET `payload_sha256`) dit : « Le site a mis de
   côté N familles », avec la famille et la raison en mots d'opérateur ; « rien d'écarté » si la liste est vide ; rien
   tant qu'aucun événement n'est arrivé. Parties manquantes = « liste incomplète ».
3. Génération inconnue de la Factory : gardé et affiché « publication inconnue », jamais rattaché au hasard.
4. Aucun retrait, aucune correction, aucun renvoi automatique.
5. Liste non vide = le contrôle avant envoi a manqué quelque chose : c'est un défaut à consigner.

## 6. Migration du site et ordre de mise en service (obligatoires)

La base du site limite `event_type` et `contract_version` à des listes fermées : une migration SQL du site ajoute
`catalogue.set_aside` et `site_events.publication.v1`. Elle se pose avec le site, sur décision du propriétaire, et reste
sans effet tant que l'émission est éteinte.

Réglage du site : `SITE_SET_ASIDE_EVENTS_ENABLED` (vide = éteint, « 1 » = allumé). Il doit figurer dans le `.env.example`
du site, que seul le propriétaire écrit.

Une Factory qui ne connaît pas ce contrat met l'événement en quarantaine, et il reste en tête du flux : il peut finir par
bloquer les devis et commandes. Donc :

1. la Factory qui lit l'événement est posée d'abord ;
2. le site livre l'émission **éteinte par défaut** ;
3. le propriétaire l'allume après la pose de la Factory. Retour arrière de la Factory = éteindre d'abord.

## 7. Preuves exigées avant FIX_CANDIDATE

- Un jeu d'essai commun `docs/contracts/site_events_publication_v1/` (inventé), joué tel quel par Python et TypeScript :
  liste vide, une famille, image partagée par deux familles, clé illisible, deux parties, chaque refus.
- Un document d'essai commun par règle de niveau famille ou image : le site l'écarte avec ce nom, la Factory le refuse
  avant envoi avec ce même nom.
- Site : le reste du catalogue est servi ; une règle de niveau document bloque encore tout.
- Factory : doublon sans effet, parties dans le désordre, génération inconnue.
- Vérifications nommées au SHA exact, des deux côtés.

## 8. Ce que ce texte ne prouve pas

Aucun essai n'est attaché à ce texte. Le volume réel d'écartés n'est pas mesuré.
