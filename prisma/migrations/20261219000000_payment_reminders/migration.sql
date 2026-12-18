-- Автонапоминания клиентам о платежах (халяльные вежливые напоминания без пеней и штрафов)

ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "reminderDaysBefore" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "reminderOnDueDay" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "reminderTelegramToken" TEXT,
  ADD COLUMN IF NOT EXISTS "reminderTemplateUpcoming" TEXT,
  ADD COLUMN IF NOT EXISTS "reminderTemplateDueToday" TEXT,
  ADD COLUMN IF NOT EXISTS "reminderTemplateOverdue" TEXT;

ALTER TABLE "Client"
  ADD COLUMN IF NOT EXISTS "telegramChatId" TEXT;

CREATE TABLE IF NOT EXISTS "PaymentReminderLog" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "paymentId" TEXT,
  "clientId" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "dedupeKey" TEXT NOT NULL,
  "messageText" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SENT',
  "errorText" TEXT,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PaymentReminderLog_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PaymentReminderLog_orgId_fkey'
  ) THEN
    ALTER TABLE "PaymentReminderLog"
      ADD CONSTRAINT "PaymentReminderLog_orgId_fkey"
      FOREIGN KEY ("orgId") REFERENCES "Organization"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "PaymentReminderLog_dedupeKey_key" ON "PaymentReminderLog"("dedupeKey");
CREATE INDEX IF NOT EXISTS "PaymentReminderLog_orgId_sentAt_idx" ON "PaymentReminderLog"("orgId", "sentAt");
CREATE INDEX IF NOT EXISTS "PaymentReminderLog_contractId_idx" ON "PaymentReminderLog"("contractId");
