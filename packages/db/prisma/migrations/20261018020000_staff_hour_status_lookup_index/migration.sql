-- The fresh-history bridge drops the earlier status index with the empty
-- column. Restore it after the historical migration recreates the column.
-- Existing installations keep their current index.
CREATE INDEX IF NOT EXISTS "staff_hours_organizationId_status_idx"
ON "staff_hours" ("organizationId", "status");
