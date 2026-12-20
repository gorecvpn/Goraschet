-- Аддитивная миграция: автонапоминания в WhatsApp (с соблюдением 230-ФЗ)
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "reminderWhatsappEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "reminderWhatsappProvider" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "reminderWhatsappUrl" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "reminderWhatsappToken" TEXT;
