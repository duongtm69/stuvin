-- CreateIndex
CREATE UNIQUE INDEX "payment_provider_accounts_provider_bankCode_bankAccount_key" ON "payment_provider_accounts"("provider", "bankCode", "bankAccount");
