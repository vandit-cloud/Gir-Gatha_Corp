-- AlterTable
ALTER TABLE "StockOutward" ADD COLUMN "billingAddress" TEXT,
ADD COLUMN "orderReference" TEXT,
ADD COLUMN "sealNumber" TEXT,
ADD COLUMN "location" TEXT,
ADD COLUMN "kitchen" TEXT,
ADD COLUMN "crates" INTEGER,
ADD COLUMN "setTemp" TEXT,
ADD COLUMN "displayTemp" TEXT,
ADD COLUMN "departureTemp" TEXT;
