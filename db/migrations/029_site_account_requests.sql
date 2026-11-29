-- Cercle C, PR 3 : « Mes demandes ».
-- Une demande (devis ou commande) se rattache au compte dont l'e-mail confirmé est celui de son contact. Le rattachement vit
-- dans sa propre table : les demandes restent figées (site_request_guard, migration 024), et une demande ne se rattache
-- qu'à un seul compte. Les messages libres ne s'affichent pas dans le compte et gardent la conservation de 30 jours.
CREATE TABLE site_account_request (
  user_id     text        NOT NULL REFERENCES site_account_user (id) ON DELETE CASCADE,
  kind        text        NOT NULL CHECK (kind IN ('quote_request', 'order')),
  request_ref text        NOT NULL CHECK (request_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'),
  linked_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, request_ref)
);
CREATE INDEX site_account_request_user ON site_account_request (user_id, linked_at);
COMMENT ON TABLE site_account_request IS 'Cercle C - demande rattachée à un compte confirmé (même e-mail) ; supprimée avec le compte';

CREATE INDEX site_quote_request_contact_email ON site_quote_request (lower(contact ->> 'email')) WHERE coordinates_erased_at IS NULL;
CREATE INDEX site_order_contact_email ON site_order (lower(contact ->> 'email')) WHERE coordinates_erased_at IS NULL;

-- Vrai si la demande appartient à un client qui a un compte confirmé : déjà rattachée, ou de même e-mail qu'un compte confirmé
-- (rattachement fait à la prochaine ouverture de « Mes demandes »).
CREATE FUNCTION site_request_has_account(kind text, ref text, email text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM site_account_request a WHERE a.kind = $1 AND a.request_ref = $2)
      OR EXISTS (SELECT 1 FROM site_account_user u WHERE u."emailVerified" AND lower(u.email) = lower($3))
$$;

-- Décision de l'Owner (93e série) : avec un compte, les coordonnées d'une demande se gardent jusqu'à l'effacement du compte ou
-- la fin de la durée du compte (trois ans d'usine) ; sans compte, la durée de 30 jours ne change pas.
DROP FUNCTION site_purge_acknowledged_requests(interval);
-- Un appel à un seul argument (celui d'avant) reste valable : la durée avec un compte vaut alors trois ans, ou la durée sans
-- compte si elle est plus longue.
CREATE FUNCTION site_purge_acknowledged_requests(retention interval, account_retention interval DEFAULT NULL) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  ref text;
  erased integer := 0;
BEGIN
  account_retention := coalesce(account_retention, greatest(retention, interval '1095 days'));
  IF retention < interval '1 day' THEN
    RAISE EXCEPTION 'site_purge_acknowledged_requests : rétention d''au moins un jour';
  END IF;
  IF account_retention < retention THEN
    RAISE EXCEPTION 'site_purge_acknowledged_requests : la durée avec un compte ne peut pas être plus courte que la durée sans compte';
  END IF;
  FOR ref IN
    SELECT quote_ref FROM site_quote_request WHERE acked_at < now() - retention AND coordinates_erased_at IS NULL
      AND (acked_at < now() - account_retention OR NOT site_request_has_account('quote_request', quote_ref, contact ->> 'email'))
    UNION ALL SELECT order_ref FROM site_order WHERE acked_at < now() - retention AND coordinates_erased_at IS NULL
      AND (acked_at < now() - account_retention OR NOT site_request_has_account('order', order_ref, contact ->> 'email'))
    UNION ALL SELECT message_ref FROM site_message WHERE acked_at < now() - retention AND coordinates_erased_at IS NULL
  LOOP
    PERFORM site_erase_request(ref);
    erased := erased + 1;
  END LOOP;
  RETURN erased;
END $$;
