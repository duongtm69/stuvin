CREATE TABLE "account_notification_settings" (
  "userId" TEXT NOT NULL PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "feedEmailEnabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
-- Preserve a previously persisted account preference without creating a fictitious tenant.
INSERT INTO "account_notification_settings" ("userId", "feedEmailEnabled", "updatedAt")
SELECT p."userId", p.enabled, CURRENT_TIMESTAMP
FROM "user_notification_preferences" p JOIN users u ON u.id = p."userId"
WHERE p."organizationId" = 'global' AND p."notificationType" = 'FEED_NEW_POST' AND p.channel = 'EMAIL'
ON CONFLICT ("userId") DO NOTHING;
ALTER TABLE "account_notification_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "account_notification_settings" FORCE ROW LEVEL SECURITY;
CREATE POLICY account_notification_settings_self ON "account_notification_settings" FOR ALL TO stuvin_app
  USING ("userId" = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK ("userId" = NULLIF(current_setting('app.current_user_id', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON "account_notification_settings" TO stuvin_app, stuvin_platform_admin;
