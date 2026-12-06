CREATE TABLE auth_rate_limits (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  "lastRequest" BIGINT NOT NULL
);
CREATE INDEX auth_rate_limits_last_request_idx ON auth_rate_limits ("lastRequest");
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_rate_limits TO stuvin_app, stuvin_platform_admin;

-- Serialize replacement with factor activation on the same user, including concurrent requests.
CREATE FUNCTION guard_active_studio_factor_delete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE active BOOLEAN;
BEGIN
  SELECT "studioTwoFactorEnabled" INTO active FROM users WHERE id = OLD."userId" FOR UPDATE;
  IF active THEN
    RAISE EXCEPTION 'Disable two-step verification before replacing an authenticator';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER guard_active_studio_factor_delete BEFORE DELETE ON studio_two_factors
FOR EACH ROW EXECUTE FUNCTION guard_active_studio_factor_delete();
