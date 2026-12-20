-- Outwards saved while the single-location format was back (20 Dec onwards) have their location
-- only on the outward. Copy it onto lines that have none, so they print in the per-location layout.
-- Lines that already have their own location are left alone; safe to run on any data.
UPDATE "StockOutwardItem" AS i
SET "location" = btrim(regexp_replace(o."location", '\s+', ' ', 'g'))
FROM "StockOutward" AS o
WHERE i."outwardId" = o."id"
  AND i."location" IS NULL
  AND o."location" IS NOT NULL
  AND btrim(o."location") <> '';
