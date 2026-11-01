-- A follow-up delivery (INW-…/B) points at the first inward of its delivery set.
ALTER TABLE "StockInward" ADD COLUMN "parentInwardId" TEXT;

CREATE INDEX "StockInward_parentInwardId_idx" ON "StockInward"("parentInwardId");

ALTER TABLE "StockInward" ADD CONSTRAINT "StockInward_parentInwardId_fkey" FOREIGN KEY ("parentInwardId") REFERENCES "StockInward"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
