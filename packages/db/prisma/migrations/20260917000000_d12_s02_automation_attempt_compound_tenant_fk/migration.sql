-- DropForeignKey
ALTER TABLE "automation_execution_attempts" DROP CONSTRAINT IF EXISTS "automation_execution_attempts_stepExecutionId_fkey";

-- CreateIndex
CREATE INDEX IF NOT EXISTS "automation_execution_attempts_organizationId_stepExecutionI_idx" ON "automation_execution_attempts"("organizationId", "stepExecutionId");

-- AddForeignKey
ALTER TABLE "automation_execution_attempts" DROP CONSTRAINT IF EXISTS "automation_execution_attempts_stepExecutionId_organization_fkey";
ALTER TABLE "automation_execution_attempts" ADD CONSTRAINT "automation_execution_attempts_stepExecutionId_organization_fkey" FOREIGN KEY ("stepExecutionId", "organizationId") REFERENCES "automation_step_executions"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
