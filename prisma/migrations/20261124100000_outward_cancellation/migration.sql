-- Cancelling an outward keeps the entry and records when, by whom and why.
ALTER TABLE "StockOutward" ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelledById" TEXT,
ADD COLUMN "cancelReason" TEXT,
ADD COLUMN "cancelReturnedStock" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "StockOutward" ADD CONSTRAINT "StockOutward_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
