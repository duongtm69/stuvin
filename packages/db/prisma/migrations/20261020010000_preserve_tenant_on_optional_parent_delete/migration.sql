-- STUVIN: optional references may be cleared; required tenant ownership must survive.
-- PostgreSQL 15+ column-scoped SET NULL is intentionally maintained in SQL because
-- Prisma 6 cannot express the delete column list in schema.prisma.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Acquire child and referenced table locks in a deterministic order before DDL.
-- If a busy database cannot grant these locks, abort without a partial change.
LOCK TABLE
  "public"."community_access_tiers",
  "public"."community_comments",
  "public"."community_moderation_events",
  "public"."community_post_audiences",
  "public"."community_posts",
  "public"."customer_profiles",
  "public"."leads",
  "public"."marketing_campaigns",
  "public"."marketing_segments",
  "public"."marketing_templates",
  "public"."media_collection_audiences"
IN ACCESS EXCLUSIVE MODE;

ALTER TABLE "public"."community_comments"
  DROP CONSTRAINT "community_comments_customerProfileId_organizationId_fkey",
  ADD CONSTRAINT "community_comments_customerProfileId_organizationId_fkey"
    FOREIGN KEY ("customerProfileId", "organizationId") REFERENCES "public"."customer_profiles" ("id", "organizationId")
    ON DELETE SET NULL ("customerProfileId") ON UPDATE CASCADE;

ALTER TABLE "public"."community_moderation_events"
  DROP CONSTRAINT "community_moderation_events_postId_organizationId_fkey",
  ADD CONSTRAINT "community_moderation_events_postId_organizationId_fkey"
    FOREIGN KEY ("postId", "organizationId") REFERENCES "public"."community_posts" ("id", "organizationId")
    ON DELETE SET NULL ("postId") ON UPDATE CASCADE;

ALTER TABLE "public"."community_post_audiences"
  DROP CONSTRAINT "community_post_audiences_accessTierId_organizationId_fkey",
  ADD CONSTRAINT "community_post_audiences_accessTierId_organizationId_fkey"
    FOREIGN KEY ("accessTierId", "organizationId") REFERENCES "public"."community_access_tiers" ("id", "organizationId")
    ON DELETE SET NULL ("accessTierId") ON UPDATE CASCADE;

ALTER TABLE "public"."leads"
  DROP CONSTRAINT "leads_convertedCustomerProfileId_organizationId_fkey",
  ADD CONSTRAINT "leads_convertedCustomerProfileId_organizationId_fkey"
    FOREIGN KEY ("convertedCustomerProfileId", "organizationId") REFERENCES "public"."customer_profiles" ("id", "organizationId")
    ON DELETE SET NULL ("convertedCustomerProfileId") ON UPDATE CASCADE;

ALTER TABLE "public"."marketing_campaigns"
  DROP CONSTRAINT "marketing_campaigns_segmentId_organizationId_fkey",
  ADD CONSTRAINT "marketing_campaigns_segmentId_organizationId_fkey"
    FOREIGN KEY ("segmentId", "organizationId") REFERENCES "public"."marketing_segments" ("id", "organizationId")
    ON DELETE SET NULL ("segmentId") ON UPDATE CASCADE,
  DROP CONSTRAINT "marketing_campaigns_templateId_organizationId_fkey",
  ADD CONSTRAINT "marketing_campaigns_templateId_organizationId_fkey"
    FOREIGN KEY ("templateId", "organizationId") REFERENCES "public"."marketing_templates" ("id", "organizationId")
    ON DELETE SET NULL ("templateId") ON UPDATE CASCADE;

-- Retain ACCESS_TIER audience rows when their tier is removed. Removing the rows
-- could broaden media access because an empty collection audience is unrestricted.
ALTER TABLE "public"."media_collection_audiences"
  DROP CONSTRAINT "media_collection_audiences_accessTierId_organizationId_fkey",
  ADD CONSTRAINT "media_collection_audiences_accessTierId_organizationId_fkey"
    FOREIGN KEY ("accessTierId", "organizationId") REFERENCES "public"."community_access_tiers" ("id", "organizationId")
    ON DELETE SET NULL ("accessTierId") ON UPDATE CASCADE;

COMMIT;
