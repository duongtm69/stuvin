BEGIN;
-- Existing database default privileges may grant table-wide writes at CREATE TABLE time.
REVOKE ALL PRIVILEGES ON TABLE email_dispatch_provider_receipts FROM PUBLIC,stuvin_app;
GRANT SELECT ON TABLE email_dispatch_provider_receipts TO stuvin_app;
GRANT UPDATE(status,"errorCode","processedAt","updatedAt") ON TABLE email_dispatch_provider_receipts TO stuvin_app;
COMMIT;
