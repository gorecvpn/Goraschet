-- Stage 5: Murabaha deal disputes & freeze, PlatformAdmin RBAC role

ALTER TABLE "PlatformAdmin" ADD COLUMN IF NOT EXISTS "role" TEXT NOT NULL DEFAULT 'SUPERADMIN';

ALTER TABLE "P2pDeal" ADD COLUMN IF NOT EXISTS "frozen" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "P2pDeal" ADD COLUMN IF NOT EXISTS "frozenReason" TEXT;

CREATE TABLE IF NOT EXISTS "DealDispute" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reason" TEXT NOT NULL,
    "openedBy" TEXT NOT NULL,
    "adminNotes" TEXT,
    "resolution" TEXT,
    "resolvedByAdminEmail" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealDispute_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'DealDispute_dealId_fkey'
    ) THEN
        ALTER TABLE "DealDispute"
            ADD CONSTRAINT "DealDispute_dealId_fkey"
            FOREIGN KEY ("dealId") REFERENCES "P2pDeal"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "DealDispute_dealId_idx" ON "DealDispute"("dealId");
CREATE INDEX IF NOT EXISTS "DealDispute_status_idx" ON "DealDispute"("status");
