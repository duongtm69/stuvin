-- Account-wide self-service requests use authenticated user context, never a fabricated tenant.
CREATE POLICY privacy_subject_self_service_read ON platform_privacy_requests
  FOR SELECT TO stuvin_app
  USING ("organizationId" IS NULL AND "subjectUserId" = NULLIF(current_setting('app.current_user_id',true),''));

CREATE POLICY privacy_subject_self_service_insert ON platform_privacy_requests
  FOR INSERT TO stuvin_app
  WITH CHECK (
    "organizationId" IS NULL
    AND "subjectUserId" = NULLIF(current_setting('app.current_user_id',true),'')
    AND "requestedBy" = NULLIF(current_setting('app.current_user_id',true),'')
    AND "requestType" = 'DELETE' AND status = 'REQUESTED'
  );

CREATE UNIQUE INDEX privacy_global_active_deletion_key ON platform_privacy_requests ("subjectUserId")
  WHERE "organizationId" IS NULL AND "requestType" = 'DELETE'
    AND status IN ('REQUESTED','IDENTITY_VERIFICATION','APPROVED','PROCESSING');
