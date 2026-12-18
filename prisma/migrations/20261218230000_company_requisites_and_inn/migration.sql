-- Реквизиты ИП / ООО и ИНН компании для PDF-договоров Мурабаха и антифрод-проверок
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "legalName" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "inn" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "kpp" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "ogrn" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "legalAddress" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "bankName" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "bik" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "checkingAccount" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "corrAccount" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "signerName" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "signerTitle" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "contractCity" TEXT;

CREATE INDEX IF NOT EXISTS "Organization_inn_idx" ON "Organization"("inn");
