CREATE UNIQUE INDEX "member_plan_changes_invoiceId_key" ON "member_plan_changes"("invoiceId");
ALTER TABLE "member_plan_changes" ADD CONSTRAINT "member_plan_changes_invoiceId_organizationId_fkey"
  FOREIGN KEY ("invoiceId", "organizationId") REFERENCES "invoices"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
