-- Log the wastage already typed into received inwards' Wastage boxes, so the Wastage page
-- history starts complete. A line's wastageQty also holds what "Record Disposal" took out
-- of it (already logged as WAREHOUSE rows), so only the rest is logged here.
DO $$
DECLARE
  rec RECORD;
  seq INTEGER;
  yr TEXT := to_char(now(), 'YYYY');
BEGIN
  FOR rec IN
    SELECT
      inward."id" AS inward_id,
      inward."date",
      inward."warehouseId",
      inward."supplierId",
      inward."receivedById",
      line."itemId",
      SUM(line."wastageQty") - COALESCE((
        SELECT SUM(w."quantity") FROM "Wastage" w
        WHERE w."inwardId" = inward."id" AND w."itemId" = line."itemId" AND w."stage" = 'WAREHOUSE'
      ), 0) AS qty
    FROM "StockInward" inward
    JOIN "StockInwardItem" line ON line."inwardId" = inward."id"
    WHERE inward."status" = 'RECEIVED'
    GROUP BY inward."id", line."itemId"
    HAVING SUM(line."wastageQty") > 0
    ORDER BY inward."date", inward."inwardNumber"
  LOOP
    CONTINUE WHEN rec.qty <= 0;

    INSERT INTO "NumberSequence" ("key", "lastValue", "updatedAt") VALUES ('WASTAGE-' || yr, 1, now())
    ON CONFLICT ("key") DO UPDATE SET "lastValue" = "NumberSequence"."lastValue" + 1, "updatedAt" = now()
    RETURNING "lastValue" INTO seq;

    INSERT INTO "Wastage" (
      "id", "wastageNumber", "stage", "itemId", "warehouseId", "supplierId", "inwardId",
      "quantity", "reason", "date", "recordedById", "createdAt"
    ) VALUES (
      gen_random_uuid()::text, 'WST-' || yr || '-' || lpad(seq::text, 6, '0'), 'INWARD', rec."itemId",
      rec."warehouseId", rec."supplierId", rec.inward_id, rec.qty, 'OTHER', rec."date", rec."receivedById", now()
    );
  END LOOP;
END $$;
