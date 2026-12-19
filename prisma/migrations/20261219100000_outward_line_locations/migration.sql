-- Per-line delivery locations on stock outwards, plus a saved list of locations.

-- AlterTable
ALTER TABLE "StockOutwardItem" ADD COLUMN "location" TEXT;

-- CreateTable
CREATE TABLE "SavedLocation" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedLocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SavedLocation_name_key" ON "SavedLocation"("name");

-- Existing outwards had one location for the whole slip: copy it onto each of their lines,
-- so old challans print in the new per-location layout without being edited.
UPDATE "StockOutwardItem" AS i
SET "location" = btrim(regexp_replace(o."location", '\s+', ' ', 'g'))
FROM "StockOutward" AS o
WHERE i."outwardId" = o."id"
  AND o."location" IS NOT NULL
  AND btrim(o."location") <> '';

-- Start the saved list with every location already used.
INSERT INTO "SavedLocation" ("id", "name")
SELECT gen_random_uuid()::text, loc
FROM (
    SELECT DISTINCT btrim(regexp_replace("location", '\s+', ' ', 'g')) AS loc
    FROM "StockOutward"
    WHERE "location" IS NOT NULL AND btrim("location") <> ''
) AS used
ON CONFLICT ("name") DO NOTHING;
