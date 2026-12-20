-- Персональный бэкап компании в Telegram (только добавление колонок)
ALTER TABLE "Organization" ADD COLUMN "backupTelegramEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Organization" ADD COLUMN "backupTelegramBotToken" TEXT;
ALTER TABLE "Organization" ADD COLUMN "backupTelegramChatId" TEXT;
ALTER TABLE "Organization" ADD COLUMN "backupTelegramSchedule" TEXT NOT NULL DEFAULT 'DAILY';
ALTER TABLE "Organization" ADD COLUMN "backupTelegramHour" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "Organization" ADD COLUMN "lastTelegramBackupAt" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN "lastTelegramBackupError" TEXT;
