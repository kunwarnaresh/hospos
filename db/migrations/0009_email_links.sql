-- Email verification and password reset: single-use links sent by email.

ALTER TABLE users_and_staff ADD COLUMN email_verified_at timestamptz;

CREATE TABLE auth_email_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid        NOT NULL,
  user_id    uuid        NOT NULL,
  purpose    varchar(20) NOT NULL CHECK (purpose IN ('VERIFY_EMAIL', 'RESET_PASSWORD')),
  -- Only a digest is kept, so a copy of this table cannot be used to take over an account.
  token_hash text        NOT NULL CHECK (char_length(token_hash) = 64),
  expires_at timestamptz NOT NULL,
  -- Set when the link is used, or replaced by a newer one.
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT email_tokens_user_fk FOREIGN KEY (tenant_id, user_id) REFERENCES users_and_staff (tenant_id, id)
);
CREATE UNIQUE INDEX email_tokens_hash_uq ON auth_email_tokens (tenant_id, token_hash);
CREATE INDEX email_tokens_user_idx ON auth_email_tokens (tenant_id, user_id, purpose);

ALTER TABLE auth_email_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_email_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON auth_email_tokens
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE TRIGGER auth_email_tokens_touch BEFORE UPDATE ON auth_email_tokens
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

GRANT SELECT, INSERT, UPDATE ON auth_email_tokens TO hospos_app;
