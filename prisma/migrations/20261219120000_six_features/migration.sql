-- Additive migration: notification sync, self-service password recovery, client/contract photos, staff invites

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "notificationPrefs" JSONB;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "notificationReadIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "telegramChatId" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "recoveryCodeHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "resetCodeHash" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "resetCodeExpiresAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "resetCodeAttempts" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "ClientPhoto" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'PASSPORT_MAIN',
    "label" TEXT,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientPhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ClientPhoto_orgId_clientId_idx" ON "ClientPhoto"("orgId", "clientId");

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClientPhoto_orgId_fkey') THEN
        ALTER TABLE "ClientPhoto" ADD CONSTRAINT "ClientPhoto_orgId_fkey"
            FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClientPhoto_clientId_fkey') THEN
        ALTER TABLE "ClientPhoto" ADD CONSTRAINT "ClientPhoto_clientId_fkey"
            FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ContractPhoto" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'PRODUCT',
    "label" TEXT,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractPhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ContractPhoto_orgId_contractId_idx" ON "ContractPhoto"("orgId", "contractId");

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ContractPhoto_orgId_fkey') THEN
        ALTER TABLE "ContractPhoto" ADD CONSTRAINT "ContractPhoto_orgId_fkey"
            FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ContractPhoto_contractId_fkey') THEN
        ALTER TABLE "ContractPhoto" ADD CONSTRAINT "ContractPhoto_contractId_fkey"
            FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "StaffInvite" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'MANAGER',
    "seeAllClients" BOOLEAN NOT NULL DEFAULT false,
    "canDelete" BOOLEAN NOT NULL DEFAULT false,
    "monthlySalary" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "StaffInvite_token_key" ON "StaffInvite"("token");
CREATE INDEX IF NOT EXISTS "StaffInvite_orgId_createdAt_idx" ON "StaffInvite"("orgId", "createdAt");

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StaffInvite_orgId_fkey') THEN
        ALTER TABLE "StaffInvite" ADD CONSTRAINT "StaffInvite_orgId_fkey"
            FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StaffInvite_createdById_fkey') THEN
        ALTER TABLE "StaffInvite" ADD CONSTRAINT "StaffInvite_createdById_fkey"
            FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
