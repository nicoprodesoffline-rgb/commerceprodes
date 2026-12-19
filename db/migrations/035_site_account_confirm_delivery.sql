-- Cercle C : preuve d'envoi du lien de confirmation d'une inscription (heure rendue par un transport réel). Sans elle, une inscription jamais
-- confirmée n'est pas effacée : la personne n'a pas pu confirmer. Aucun transport réel n'existe à ce jour : la table reste vide.
CREATE TABLE site_account_confirm_delivery (
  user_id      text        PRIMARY KEY REFERENCES site_account_user (id) ON DELETE CASCADE,
  delivered_at timestamptz NOT NULL
);
COMMENT ON TABLE site_account_confirm_delivery IS 'Cercle C - premier envoi prouvé du lien de confirmation : aucune coordonnée ; supprimé avec le compte';
