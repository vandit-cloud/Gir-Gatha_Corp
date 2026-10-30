-- AlterTable
ALTER TABLE "Wastage" ADD COLUMN     "inwardId" TEXT;

-- AddForeignKey
ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_inwardId_fkey" FOREIGN KEY ("inwardId") REFERENCES "StockInward"("id") ON DELETE SET NULL ON UPDATE CASCADE;
