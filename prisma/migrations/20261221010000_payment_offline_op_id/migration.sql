-- Strictly additive migration: idempotency key for offline PWA payment sync
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "clientOpId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Payment_orgId_clientOpId_key" ON "Payment"("orgId", "clientOpId");
