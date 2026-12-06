ALTER TABLE "member_provider_operations" ADD CONSTRAINT "member_provider_operations_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
