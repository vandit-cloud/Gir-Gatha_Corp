-- Saved list of kitchens for the stock outward form, like the saved locations.

-- CreateTable
CREATE TABLE "SavedKitchen" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedKitchen_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SavedKitchen_name_key" ON "SavedKitchen"("name");

-- Start the list with every kitchen already used. When one was typed in different cases
-- ("Food Zone", "FOOD ZONE"), only the most used spelling is added. Outwards are not changed.
INSERT INTO "SavedKitchen" ("id", "name")
SELECT DISTINCT ON (lower(name)) gen_random_uuid()::text, name
FROM (
    SELECT btrim(regexp_replace("kitchen", '\s+', ' ', 'g')) AS name, count(*) AS uses
    FROM "StockOutward"
    WHERE "kitchen" IS NOT NULL AND btrim("kitchen") <> ''
    GROUP BY 1
) AS used
ORDER BY lower(name), uses DESC, name;
