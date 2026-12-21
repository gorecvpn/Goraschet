-- Strictly additive: idempotent clientOpId for full PWA offline sync deduplication
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "clientOpId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Client_orgId_clientOpId_key" ON "Client"("orgId", "clientOpId");

ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "clientOpId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Contract_orgId_clientOpId_key" ON "Contract"("orgId", "clientOpId");

ALTER TABLE "CashTransaction" ADD COLUMN IF NOT EXISTS "clientOpId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "CashTransaction_orgId_clientOpId_key" ON "CashTransaction"("orgId", "clientOpId");

ALTER TABLE "BlacklistEntry" ADD COLUMN IF NOT EXISTS "clientOpId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "BlacklistEntry_orgId_clientOpId_key" ON "BlacklistEntry"("orgId", "clientOpId");
