CREATE INDEX "platform_privacy_requests_expired_artifact_idx"
ON "platform_privacy_requests" ("exportExpiresAt", "id")
WHERE "requestType" = 'EXPORT'
  AND "status" = 'COMPLETED'
  AND "metadata" ? 'exportArtifact';
