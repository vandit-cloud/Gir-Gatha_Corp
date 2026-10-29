-- AlterTable
ALTER TABLE "Wastage" ADD COLUMN     "supplierId" TEXT;

-- AddForeignKey
ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
