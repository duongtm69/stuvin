BEGIN;

-- Default privileges may grant UPDATE when the table is created. Recorded
-- billing instructions only permit fixture/retention deletion by platform role.
REVOKE ALL ON enrollment_billing_agreements FROM stuvin_platform_admin;
GRANT SELECT, INSERT, DELETE ON enrollment_billing_agreements TO stuvin_platform_admin;

COMMIT;
