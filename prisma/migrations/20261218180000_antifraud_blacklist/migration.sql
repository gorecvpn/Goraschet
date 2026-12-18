-- Антифрод платформы ГораСчёт: чёрный список по телефону / паспорту / ИНН.
-- Имя модели BlacklistEntry уже занято общим чёрным списком компаний, поэтому таблица называется PlatformBlacklistEntry.
-- Идемпотентно: можно применять повторно.
CREATE TABLE IF NOT EXISTS "PlatformBlacklistEntry" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "normalizedValue" TEXT NOT NULL,
    "rawValue" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByAdminEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformBlacklistEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PlatformBlacklistEntry_type_normalizedValue_key" ON "PlatformBlacklistEntry"("type", "normalizedValue");
CREATE INDEX IF NOT EXISTS "PlatformBlacklistEntry_type_active_idx" ON "PlatformBlacklistEntry"("type", "active");
