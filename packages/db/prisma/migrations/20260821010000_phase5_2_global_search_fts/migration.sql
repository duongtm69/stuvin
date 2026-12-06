-- Phase 5.2 — Global Search Trigram & Full-Text Search Indexes

-- Enable pg_trgm extension for fast similarity and ILIKE search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- GIN trigram indexes for high-speed multi-tenant search
CREATE INDEX IF NOT EXISTS "idx_students_search_trgm"
  ON "students" USING GIN ("fullName" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "idx_customer_profiles_search_trgm"
  ON "customer_profiles" USING GIN ("fullName" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "idx_teachers_search_trgm"
  ON "teachers" USING GIN ("fullName" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "idx_class_schedules_search_trgm"
  ON "class_schedules" USING GIN ("name" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "idx_leads_search_trgm"
  ON "leads" USING GIN ("displayName" gin_trgm_ops);
