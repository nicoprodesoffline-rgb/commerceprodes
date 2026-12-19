-- Cercle C : purge des comptes inactifs à 3 ans (1 095 jours), préavis par e-mail 30 jours avant (décisions de l'Owner a-c-effacement-30j et
-- a-c-prevenir-purge). Aucune tâche planifiée ici : le script `accounts:purge` est lancé à la main, et la planification se fera à la pose.
ALTER TABLE site_account_mail DROP CONSTRAINT site_account_mail_kind_check;
ALTER TABLE site_account_mail ADD CONSTRAINT site_account_mail_kind_check CHECK (kind IN ('confirm','reset','two_factor_changed','inactivity_notice'));
-- Un préavis par compte : `activity_at` est la dernière activité vue à l'écriture ; si elle change, le préavis ne vaut plus.
-- `delivered_at` est la preuve d'envoi (heure rendue par un transport réel) : vide, aucun effacement. Aucun transport réel n'existe à ce jour.
CREATE TABLE site_account_purge_notice (
  user_id     text        PRIMARY KEY REFERENCES site_account_user (id) ON DELETE CASCADE,
  activity_at timestamptz NOT NULL,
  due_at      timestamptz NOT NULL,
  written_at  timestamptz NOT NULL,
  delivered_at timestamptz NULL,
  CHECK (due_at > written_at)
);
COMMENT ON TABLE site_account_purge_notice IS 'Cercle C - préavis de purge et sa preuve d''envoi : aucune coordonnée ; supprimé avec le compte';
