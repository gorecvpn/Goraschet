-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'COLLECTOR';

-- AlterEnum
ALTER TYPE "CashTxType" ADD VALUE 'SUPPLIER_PAYMENT';

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "investorDefaultShareBp" INTEGER NOT NULL DEFAULT 7000,
ADD COLUMN     "investorMode" TEXT NOT NULL DEFAULT 'CONTRACT',
ADD COLUMN     "investorShowOverdue" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "onboardingHidden" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SalaryAccrual" ADD COLUMN     "approvedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Investor" ADD COLUMN     "address" TEXT,
ADD COLUMN     "archived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoReinvestProfit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoReinvestReturns" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "passport" TEXT,
ADD COLUMN     "paused" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "intervalDays" INTEGER,
ADD COLUMN     "stageId" TEXT,
ADD COLUMN     "supplierId" TEXT;

-- AlterTable
ALTER TABLE "CashTransaction" ADD COLUMN     "supplierId" TEXT;

-- CreateTable
CREATE TABLE "ContractFunding" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "investorId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "sharePpm" INTEGER NOT NULL,
    "profitShareBp" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractFunding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "notes" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractStage" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "color" TEXT NOT NULL DEFAULT '#0f766e',

    CONSTRAINT "ContractStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientMessage" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "fromClient" BOOLEAN NOT NULL DEFAULT true,
    "text" TEXT NOT NULL,
    "userId" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContractFunding_investorId_idx" ON "ContractFunding"("investorId");

-- CreateIndex
CREATE UNIQUE INDEX "ContractFunding_contractId_investorId_key" ON "ContractFunding"("contractId", "investorId");

-- CreateIndex
CREATE INDEX "Supplier_orgId_idx" ON "Supplier"("orgId");

-- CreateIndex
CREATE INDEX "ContractStage_orgId_position_idx" ON "ContractStage"("orgId", "position");

-- CreateIndex
CREATE INDEX "ClientMessage_orgId_readAt_idx" ON "ClientMessage"("orgId", "readAt");

-- CreateIndex
CREATE INDEX "ClientMessage_clientId_createdAt_idx" ON "ClientMessage"("clientId", "createdAt");

-- AddForeignKey
ALTER TABLE "ContractFunding" ADD CONSTRAINT "ContractFunding_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractFunding" ADD CONSTRAINT "ContractFunding_investorId_fkey" FOREIGN KEY ("investorId") REFERENCES "Investor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractStage" ADD CONSTRAINT "ContractStage_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientMessage" ADD CONSTRAINT "ClientMessage_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientMessage" ADD CONSTRAINT "ClientMessage_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ContractStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Существующие начисления зарплаты считаем утверждёнными, чтобы их можно было выплатить как раньше
UPDATE "SalaryAccrual" SET "approvedAt" = "createdAt" WHERE "approvedAt" IS NULL;
