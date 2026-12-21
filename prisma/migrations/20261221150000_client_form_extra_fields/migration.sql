-- Strictly additive nullable fields on Client for upgraded ClientForm
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "email" TEXT;
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "passportIssuedAt" DATE;
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "monthlyIncome" INTEGER;
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "telegramUsername" TEXT;
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "whatsappPhone" TEXT;
