-- STUVIN: explicit permission for creating notifications on behalf of a studio.
INSERT INTO "role_permissions" ("id", "role", "permissionKey")
VALUES ('notification_write_admin', 'ADMIN', 'notification.write'),
       ('notification_write_operator', 'OPERATOR', 'notification.write')
ON CONFLICT ("role", "permissionKey") DO NOTHING;
