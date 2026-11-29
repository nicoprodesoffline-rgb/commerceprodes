-- Cercle C, PR 4 : le carnet du compte. Plusieurs adresses de livraison (au plus 20), une seule adresse de facturation,
-- choisies à chaque demande. Une demande garde sa propre copie des adresses (colonne `addresses`, figée par la migration 024) :
-- modifier ou retirer une adresse du carnet ne réécrit aucune demande déjà envoyée. Le carnet part avec le compte.
CREATE TABLE site_account_address (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     text        NOT NULL REFERENCES site_account_user (id) ON DELETE CASCADE,
  kind        text        NOT NULL CHECK (kind IN ('delivery', 'billing')),
  name        text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  line1       text        NOT NULL CHECK (char_length(line1) BETWEEN 1 AND 200),
  line2       text        NULL CHECK (line2 IS NULL OR char_length(line2) BETWEEN 1 AND 200),
  postal_code text        NOT NULL CHECK (char_length(postal_code) BETWEEN 1 AND 10),
  city        text        NOT NULL CHECK (char_length(city) BETWEEN 1 AND 100),
  country     text        NOT NULL DEFAULT 'FR' CHECK (country = 'FR'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX site_account_address_user ON site_account_address (user_id, kind, created_at);
CREATE UNIQUE INDEX site_account_address_one_billing ON site_account_address (user_id) WHERE kind = 'billing';
COMMENT ON TABLE site_account_address IS 'Cercle C - carnet du compte : livraisons (20 au plus) et une facturation ; jamais lu par une demande déjà envoyée';
