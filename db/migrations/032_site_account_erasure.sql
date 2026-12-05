-- Cercle C, PR 8 : le client efface son compte (contrat site_account_erasure.v1, lu par la Factory).
-- Au clic, le compte et tout ce qui lui est rattaché sont supprimés, les coordonnées de ses demandes effacées sur le site ; seul reste
-- l'ordre ci-dessous : son numéro, sa date et les références des demandes, dont la Factory a besoin pour effacer à son tour. Aucun nom,
-- e-mail, téléphone ni identifiant de compte n'y entre. Migration additive : aucune table existante n'est modifiée.

CREATE SEQUENCE site_account_erasure_number AS integer MINVALUE 1 MAXVALUE 999999 NO CYCLE;

-- Une référence de demande, comme `site_account_request.request_ref` et `object_ref` dans la Factory.
CREATE FUNCTION site_account_erasure_refs_ok(refs text[]) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT cardinality(refs) <= 500 AND NOT EXISTS (SELECT 1 FROM unnest(refs) r WHERE r IS NULL OR r !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$')
$$;

-- `status_hash` : empreinte du lien privé d'état donné au client au clic (le lien lui-même n'est jamais gardé). Plus de 500 demandes :
-- plusieurs ordres partagent la même empreinte, l'effacement est « effectué » quand tous sont accusés.
CREATE TABLE site_account_erasure (
  order_id     text        PRIMARY KEY CHECK (order_id ~ '^AE-[0-9]{4}-[0-9]{6}$'),
  requested_at timestamptz NOT NULL CHECK (requested_at = date_trunc('second', requested_at)),
  request_refs text[]      NOT NULL CHECK (site_account_erasure_refs_ok(request_refs)),
  status_hash  text        NOT NULL CHECK (status_hash ~ '^[0-9a-f]{64}$'),
  ack          jsonb       NULL,
  acked_at     timestamptz NULL,
  CHECK ((ack IS NULL) = (acked_at IS NULL))
);
CREATE INDEX site_account_erasure_status ON site_account_erasure (status_hash);
CREATE INDEX site_account_erasure_pending ON site_account_erasure (order_id COLLATE "C") WHERE ack IS NULL;
COMMENT ON TABLE site_account_erasure IS 'Cercle C - ordres d''effacement de compte lus par la Factory ; aucune coordonnée ; ajout seul, l''accusé posé une fois';

-- Ajout seul : seul l'accusé se pose, une fois ; rien ne se supprime ni ne se réécrit.
CREATE FUNCTION site_account_erasure_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'site_account_erasure : un ordre ne se supprime pas';
  END IF;
  IF OLD.ack IS NOT NULL OR NEW.ack IS NULL OR NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.requested_at IS DISTINCT FROM OLD.requested_at
     OR NEW.request_refs IS DISTINCT FROM OLD.request_refs OR NEW.status_hash IS DISTINCT FROM OLD.status_hash THEN
    RAISE EXCEPTION 'site_account_erasure : seul l''accusé se pose, une fois';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER site_account_erasure_guard BEFORE UPDATE OR DELETE ON site_account_erasure FOR EACH ROW EXECUTE FUNCTION site_account_erasure_guard();
CREATE TRIGGER site_account_erasure_no_truncate BEFORE TRUNCATE ON site_account_erasure FOR EACH STATEMENT EXECUTE FUNCTION site_bc4_immutable();

-- Le message « effacement effectué » (texte `erased`) : SEULE l'adresse est gardée, jusqu'à l'accusé de la Factory et au plus sept jours,
-- puis supprimée. Table à part : la retirer suffit si l'Owner choisit de ne rien garder.
CREATE TABLE site_account_erasure_notice (
  status_hash text        PRIMARY KEY CHECK (status_hash ~ '^[0-9a-f]{64}$'),
  recipient   text        NOT NULL,
  keep_until  timestamptz NOT NULL
);
COMMENT ON TABLE site_account_erasure_notice IS 'Cercle C - adresse gardée au plus 7 jours pour écrire « effacement effectué » ; donnée personnelle';

-- Les fichiers privés du mode « fichier » à supprimer, par leur nom seul (aucune coordonnée) : ceux du compte effacé, dus tout de suite,
-- et le message « effacement effectué », dû à la fin des sept jours. Supprimés après la validation, repris à chaque geste tant qu'il en reste :
-- une panne au milieu ne perd ni n'oublie aucun fichier.
CREATE TABLE site_account_erasure_file (
  name   text        PRIMARY KEY CHECK (name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}[.]eml$'),
  due_at timestamptz NOT NULL
);

CREATE FUNCTION site_account_erasure_forget_addresses() RETURNS integer LANGUAGE sql AS $$
  WITH gone AS (DELETE FROM site_account_erasure_notice WHERE keep_until <= now() RETURNING 1) SELECT count(*)::integer FROM gone
$$;
