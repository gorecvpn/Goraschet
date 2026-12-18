-- Верификация физлиц по паспорту: статус на аккаунте + отдельная таблица фото паспорта (две стороны)

-- AlterTable
ALTER TABLE "PersonAccount" ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "PersonAccount" ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3);
ALTER TABLE "PersonAccount" ADD COLUMN IF NOT EXISTS "verificationNote" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "PersonPassportPhoto" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonPassportPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PersonPassportPhoto_personId_side_key" ON "PersonPassportPhoto"("personId", "side");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PersonPassportPhoto_personId_fkey') THEN
    ALTER TABLE "PersonPassportPhoto" ADD CONSTRAINT "PersonPassportPhoto_personId_fkey" FOREIGN KEY ("personId") REFERENCES "PersonAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
