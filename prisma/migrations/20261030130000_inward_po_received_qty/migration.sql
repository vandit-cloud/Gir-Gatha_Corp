-- AlterTable
ALTER TABLE "StockInwardItem" ADD COLUMN     "poReceivedQty" DECIMAL(14,3) NOT NULL DEFAULT 0;

-- Until now a received inward line counted its full quantity on its PO line.
UPDATE "StockInwardItem" AS line
SET "poReceivedQty" = line."quantity"
FROM "StockInward" AS inward
WHERE inward."id" = line."inwardId"
  AND inward."status" = 'RECEIVED'
  AND inward."purchaseOrderId" IS NOT NULL
  AND line."poItemId" IS NOT NULL;
