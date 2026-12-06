BEGIN;
ALTER TABLE "email_dispatch_attempts" ADD COLUMN "commandKey" VARCHAR(200);
CREATE UNIQUE INDEX "email_dispatch_attempts_dispatchId_commandKey_key" ON "email_dispatch_attempts"("dispatchId","commandKey");
COMMIT;
