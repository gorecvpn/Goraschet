-- CreateEnum
CREATE TYPE "BillingModel" AS ENUM ('SUBSCRIPTION', 'SALES_PERCENT', 'HYBRID');

-- CreateEnum
CREATE TYPE "SalesFeeBase" AS ENUM ('ITEM_PRICE', 'TOTAL_WITH_MARKUP', 'MARKUP_ONLY');

-- CreateEnum
CREATE TYPE "PlatformFeeStatus" AS ENUM ('UNPAID', 'PAID', 'WAIVED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "exchangeEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "exchangeVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "billingModel" "BillingModel" NOT NULL DEFAULT 'SUBSCRIPTION',
ADD COLUMN "salesFeeBps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "salesFeeBase" "SalesFeeBase" NOT NULL DEFAULT 'TOTAL_WITH_MARKUP';

-- CreateEnum
CREATE TYPE "P2pDealStatus" AS ENUM ('WAITING_SELLER', 'DECLINED_BY_SELLER', 'OPEN_FOR_OFFERS', 'COMPANY_SELECTED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "P2pOfferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'CLOSED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "P2pFulfillmentMode" AS ENUM ('OFFICE', 'REMOTE', 'BOTH');

-- CreateTable
CREATE TABLE "PersonAccount" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "pinHash" TEXT NOT NULL,
    "pinFailedAttempts" INTEGER NOT NULL DEFAULT 0,
    "pinLockedUntil" TIMESTAMP(3),
    "fullName" TEXT,
    "city" TEXT,
    "passport" TEXT,
    "address" TEXT,
    "workplace" TEXT,
    "monthlyIncome" INTEGER,
    "blockedAt" TIMESTAMP(3),
    "blockReason" TEXT,
    "adminNote" TEXT,
    "mustResetPin" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonSession" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhoneVerification" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "checkId" TEXT NOT NULL,
    "callPhone" TEXT NOT NULL,
    "callPhonePretty" TEXT NOT NULL,
    "isMock" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhoneVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "P2pDeal" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "status" "P2pDealStatus" NOT NULL DEFAULT 'WAITING_SELLER',
    "itemName" TEXT NOT NULL,
    "itemCategory" TEXT,
    "itemDescription" TEXT,
    "itemPrice" INTEGER NOT NULL,
    "desiredTermMonths" INTEGER NOT NULL,
    "desiredIntervalDays" INTEGER,
    "city" TEXT NOT NULL,
    "buyerFullName" TEXT NOT NULL,
    "buyerPhone" TEXT NOT NULL,
    "buyerPassport" TEXT,
    "buyerAddress" TEXT,
    "buyerWorkplace" TEXT,
    "buyerMonthlyIncome" INTEGER,
    "buyerGuarantor" TEXT,
    "buyerComment" TEXT,
    "sellerConfirmedAt" TIMESTAMP(3),
    "sellerDeclineReason" TEXT,
    "sellerSerialNumber" TEXT,
    "sellerItemNotes" TEXT,
    "sellerPhotoData" TEXT,
    "selectedOfferId" TEXT,
    "selectedOrgId" TEXT,
    "chosenFulfillmentMode" "P2pFulfillmentMode",
    "buyerSignedAt" TIMESTAMP(3),
    "companyPaidSellerAt" TIMESTAMP(3),
    "sellerHandoverAt" TIMESTAMP(3),
    "buyerReceivedAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "cancelReason" TEXT,
    "contractId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "P2pDeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "P2pOffer" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "status" "P2pOfferStatus" NOT NULL DEFAULT 'PENDING',
    "itemPrice" INTEGER NOT NULL,
    "downPayment" INTEGER NOT NULL DEFAULT 0,
    "markupBp" INTEGER NOT NULL DEFAULT 0,
    "markup" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "termMonths" INTEGER NOT NULL,
    "intervalDays" INTEGER,
    "paymentAmount" INTEGER NOT NULL,
    "fulfillmentMode" "P2pFulfillmentMode" NOT NULL DEFAULT 'BOTH',
    "officeAddress" TEXT,
    "managerContact" TEXT,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "P2pOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PersonAccount_phone_key" ON "PersonAccount"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "PersonAccount_publicId_key" ON "PersonAccount"("publicId");

-- CreateIndex
CREATE UNIQUE INDEX "PersonSession_tokenHash_key" ON "PersonSession"("tokenHash");

-- CreateIndex
CREATE INDEX "PersonSession_personId_idx" ON "PersonSession"("personId");

-- CreateIndex
CREATE INDEX "PhoneVerification_phone_purpose_status_idx" ON "PhoneVerification"("phone", "purpose", "status");

-- CreateIndex
CREATE UNIQUE INDEX "P2pDeal_code_key" ON "P2pDeal"("code");

-- CreateIndex
CREATE UNIQUE INDEX "P2pDeal_selectedOfferId_key" ON "P2pDeal"("selectedOfferId");

-- CreateIndex
CREATE UNIQUE INDEX "P2pDeal_contractId_key" ON "P2pDeal"("contractId");

-- CreateIndex
CREATE INDEX "P2pDeal_status_city_idx" ON "P2pDeal"("status", "city");

-- CreateIndex
CREATE INDEX "P2pDeal_buyerId_createdAt_idx" ON "P2pDeal"("buyerId", "createdAt");

-- CreateIndex
CREATE INDEX "P2pDeal_sellerId_createdAt_idx" ON "P2pDeal"("sellerId", "createdAt");

-- CreateIndex
CREATE INDEX "P2pDeal_selectedOrgId_idx" ON "P2pDeal"("selectedOrgId");

-- CreateIndex
CREATE UNIQUE INDEX "P2pOffer_dealId_orgId_key" ON "P2pOffer"("dealId", "orgId");

-- CreateIndex
CREATE INDEX "P2pOffer_orgId_status_idx" ON "P2pOffer"("orgId", "status");

-- AddForeignKey
ALTER TABLE "PersonSession" ADD CONSTRAINT "PersonSession_personId_fkey" FOREIGN KEY ("personId") REFERENCES "PersonAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "P2pDeal" ADD CONSTRAINT "P2pDeal_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "PersonAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "P2pDeal" ADD CONSTRAINT "P2pDeal_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "PersonAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "P2pDeal" ADD CONSTRAINT "P2pDeal_selectedOrgId_fkey" FOREIGN KEY ("selectedOrgId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "P2pDeal" ADD CONSTRAINT "P2pDeal_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "P2pOffer" ADD CONSTRAINT "P2pOffer_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "P2pDeal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "P2pOffer" ADD CONSTRAINT "P2pOffer_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "P2pOffer" ADD CONSTRAINT "P2pOffer_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "PlatformFeeAccrual" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "dealId" TEXT,
    "contractId" TEXT,
    "feeBase" "SalesFeeBase" NOT NULL,
    "baseAmount" INTEGER NOT NULL,
    "feeBps" INTEGER NOT NULL,
    "feeAmount" INTEGER NOT NULL,
    "status" "PlatformFeeStatus" NOT NULL DEFAULT 'UNPAID',
    "paidAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformFeeAccrual_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlatformFeeAccrual_orgId_status_idx" ON "PlatformFeeAccrual"("orgId", "status");

-- CreateIndex
CREATE INDEX "PlatformFeeAccrual_createdAt_idx" ON "PlatformFeeAccrual"("createdAt");

-- AddForeignKey
ALTER TABLE "PlatformFeeAccrual" ADD CONSTRAINT "PlatformFeeAccrual_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFeeAccrual" ADD CONSTRAINT "PlatformFeeAccrual_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "P2pDeal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFeeAccrual" ADD CONSTRAINT "PlatformFeeAccrual_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;
