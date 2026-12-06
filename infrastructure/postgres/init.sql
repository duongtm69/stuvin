-- PostgreSQL initialization script
-- Runs once when the container is first created

-- Create extension for UUID generation (used by cuid alternative if needed)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Create extension for case-insensitive text (used for email/slug searches)
CREATE EXTENSION IF NOT EXISTS "citext";

-- Note: Prisma handles all schema migrations via `prisma migrate`
-- This file only handles PostgreSQL extensions and database-level settings

-- Set timezone
SET timezone = 'UTC';
