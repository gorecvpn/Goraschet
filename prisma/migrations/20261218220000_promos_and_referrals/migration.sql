-- Stage 6: Promo codes & partner referrals (PromoCode, PromoRedemption)

CREATE TABLE IF NOT EXISTS "PromoCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "partnerName" TEXT,
    "description" TEXT,
    "maxUses" INTEGER,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByAdminEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromoCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PromoRedemption" (
    "id" TEXT NOT NULL,
    "promoCodeId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "discountRub" INTEGER NOT NULL DEFAULT 0,
    "bonusDays" INTEGER NOT NULL DEFAULT 0,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromoRedemption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PromoCode_code_key" ON "PromoCode"("code");
CREATE INDEX IF NOT EXISTS "PromoCode_active_idx" ON "PromoCode"("active");
CREATE INDEX IF NOT EXISTS "PromoCode_partnerName_idx" ON "PromoCode"("partnerName");

CREATE UNIQUE INDEX IF NOT EXISTS "PromoRedemption_promoCodeId_orgId_key" ON "PromoRedemption"("promoCodeId", "orgId");
CREATE INDEX IF NOT EXISTS "PromoRedemption_orgId_idx" ON "PromoRedemption"("orgId");
CREATE INDEX IF NOT EXISTS "PromoRedemption_appliedAt_idx" ON "PromoRedemption"("appliedAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PromoRedemption_promoCodeId_fkey'
    ) THEN
        ALTER TABLE "PromoRedemption"
            ADD CONSTRAINT "PromoRedemption_promoCodeId_fkey"
            FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'PromoRedemption_orgId_fkey'
    ) THEN
        ALTER TABLE "PromoRedemption"
            ADD CONSTRAINT "PromoRedemption_orgId_fkey"
            FOREIGN KEY ("orgId") REFERENCES "Organization"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
