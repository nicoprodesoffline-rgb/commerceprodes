-- Cercle C, PR 5 (migration 030) : panier du compte, retrouvé sur un autre appareil. Un panier par compte ; ni prix, ni coordonnées, ni lien avec les demandes ou les statistiques.
-- `revision` sert à la concurrence optimiste : une écriture partie d'une version périmée est refusée, jamais écrasée en silence.
CREATE TABLE site_account_cart (
  user_id text PRIMARY KEY REFERENCES site_account_user(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  ack_sequence integer NULL CHECK (ack_sequence IS NULL OR ack_sequence >= 0),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) <= 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE site_account_cart IS 'Cercle C PR 5 - brouillon du panier d''un compte (clés publiques, axes, quantités) ; aucun prix. Jamais lu par les statistiques.';
