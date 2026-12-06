-- Default staff roles allowed to handle private customer documents.
-- Per-studio custom roles and explicit role overrides remain authoritative.
INSERT INTO "role_permissions" ("id", "role", "permissionKey")
SELECT 'customer_document_' || lower(default_role::text) || '_' || action,
       default_role::"Role", 'customer_document.' || action
FROM (VALUES ('ADMIN'), ('OPERATOR'), ('FRONT_DESK')) AS roles(default_role)
CROSS JOIN (VALUES ('read'), ('manage')) AS actions(action)
ON CONFLICT ("role", "permissionKey") DO NOTHING;
