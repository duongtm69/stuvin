-- Platform-admin enrollment uses its existing credential and flag independently.
ALTER TABLE users ADD COLUMN "studioTwoFactorEnabled" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE studio_two_factors (
  id TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  secret TEXT NOT NULL,
  "backupCodes" TEXT NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT false,
  "failedVerificationCount" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3),
  "lastUsedStep" BIGINT NOT NULL DEFAULT -1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Authentication infrastructure, like users/sessions, is accessed by the auth service before tenant selection.
GRANT SELECT, INSERT, UPDATE, DELETE ON studio_two_factors TO stuvin_app, stuvin_platform_admin;

-- A change of authentication factors invalidates all existing sessions and trusted-device records.
-- Better Auth creates a replacement session after the user update within the enrollment/disable flow.
CREATE FUNCTION revoke_studio_two_factor_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."studioTwoFactorEnabled" IS DISTINCT FROM NEW."studioTwoFactorEnabled" THEN
    DELETE FROM sessions WHERE "userId" = NEW.id;
    DELETE FROM verifications WHERE value = NEW.id AND
      (identifier LIKE '2fa-%' OR identifier LIKE 'trust-device-%');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER revoke_studio_two_factor_sessions AFTER UPDATE OF "studioTwoFactorEnabled" ON users
FOR EACH ROW EXECUTE FUNCTION revoke_studio_two_factor_sessions();

-- Legacy 2fa_* JSON entries were never cryptographically verified. They are deliberately not promoted.
