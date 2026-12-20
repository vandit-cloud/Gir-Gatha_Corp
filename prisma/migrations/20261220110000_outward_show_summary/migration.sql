-- Whether the challan prints the Summary table (only shown with 2+ locations). On by default,
-- so existing outwards print it too.
ALTER TABLE "StockOutward" ADD COLUMN "showSummary" BOOLEAN NOT NULL DEFAULT true;
