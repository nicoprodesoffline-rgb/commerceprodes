-- Cercle C PR 2. BetterAuth 1.7.25 + plugin twoFactor, PostgreSQL direct.
-- Migration additive uniquement ; aucune demande, aucun contrat C0 modifié.
CREATE TABLE site_account_user (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL DEFAULT false, image text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  phone text NOT NULL, "customerType" text NOT NULL CHECK ("customerType" IN ('collectivite','particulier','entreprise','autres')),
  "twoFactorEnabled" boolean NOT NULL DEFAULT false, "lastLoginAt" timestamptz
);
CREATE UNIQUE INDEX site_account_user_email_lower ON site_account_user (lower(email));
CREATE TABLE site_account_session (
  id text PRIMARY KEY, "expiresAt" timestamptz NOT NULL, token text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "ipAddress" text, "userAgent" text, "userId" text NOT NULL REFERENCES site_account_user(id) ON DELETE CASCADE,
  "lastSeenAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX site_account_session_user ON site_account_session ("userId");
CREATE INDEX site_account_session_expiry ON site_account_session ("expiresAt");
CREATE TABLE site_account_credential (
  id text PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES site_account_user(id) ON DELETE CASCADE,
  "accessToken" text, "refreshToken" text, "idToken" text,
  "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, scope text, password text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("providerId", "accountId")
);
CREATE INDEX site_account_credential_user ON site_account_credential ("userId");
CREATE TABLE site_account_verification (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL,
  "expiresAt" timestamptz NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX site_account_verification_identifier ON site_account_verification(identifier);
CREATE TABLE site_account_two_factor (
  id text PRIMARY KEY, secret text NOT NULL, "backupCodes" text NOT NULL,
  "userId" text NOT NULL UNIQUE REFERENCES site_account_user(id) ON DELETE CASCADE,
  verified boolean NOT NULL DEFAULT true, "failedVerificationCount" integer NOT NULL DEFAULT 0, "lockedUntil" timestamptz
);
CREATE INDEX site_account_two_factor_secret ON site_account_two_factor(secret);
-- Seules les empreintes sont dans la table des liens. Le corps du message gardé reste privé en base.
CREATE TABLE site_account_link (
  token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES site_account_user(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('confirm','reset')), expires_at timestamptz NOT NULL,
  verification_identifier text, UNIQUE(user_id, purpose)
);
CREATE TABLE site_account_mail (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES site_account_user(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('confirm','reset','two_factor_changed')),
  mode text NOT NULL CHECK (mode IN ('garde','fichier')), recipient text NOT NULL,
  subject text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  file_written_at timestamptz
);
COMMENT ON TABLE site_account_mail IS 'File privée distincte des accusés B-3 ; aucun transport SMTP. Les corps contiennent des liens sensibles, jamais à exporter dans Git.';
