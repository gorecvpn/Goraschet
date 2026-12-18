-- Тарифные планы (BillingPlan) и счета на подписку (SubscriptionInvoice)
-- Идемпотентная аддитивная миграция для PostgreSQL

CREATE TABLE IF NOT EXISTS "BillingPlan" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceMonthlyRub" INTEGER NOT NULL DEFAULT 0,
    "priceYearlyRub" INTEGER NOT NULL DEFAULT 0,
    "trialDays" INTEGER NOT NULL DEFAULT 14,
    "maxContracts" INTEGER,
    "maxUsers" INTEGER,
    "maxDeals" INTEGER,
    "maxEntities" INTEGER,
    "maxCashboxes" INTEGER,
    "maxInvestors" INTEGER,
    "storefront" BOOLEAN NOT NULL DEFAULT false,
    "api" BOOLEAN NOT NULL DEFAULT false,
    "autoReminders" BOOLEAN NOT NULL DEFAULT true,
    "featuresText" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingPlan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BillingPlan_code_key" ON "BillingPlan"("code");

CREATE TABLE IF NOT EXISTS "SubscriptionInvoice" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "planCode" TEXT NOT NULL,
    "amountRub" INTEGER NOT NULL,
    "periodMonths" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "paymentMethod" TEXT,
    "dueAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "comment" TEXT,
    "createdByAdminEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionInvoice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SubscriptionInvoice_number_key" ON "SubscriptionInvoice"("number");
CREATE INDEX IF NOT EXISTS "SubscriptionInvoice_orgId_idx" ON "SubscriptionInvoice"("orgId");
CREATE INDEX IF NOT EXISTS "SubscriptionInvoice_status_idx" ON "SubscriptionInvoice"("status");
CREATE INDEX IF NOT EXISTS "SubscriptionInvoice_createdAt_idx" ON "SubscriptionInvoice"("createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'SubscriptionInvoice_orgId_fkey'
    ) THEN
        ALTER TABLE "SubscriptionInvoice"
        ADD CONSTRAINT "SubscriptionInvoice_orgId_fkey"
        FOREIGN KEY ("orgId") REFERENCES "Organization"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
