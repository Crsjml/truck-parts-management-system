-- Standardized document numbering: OEM list, invoice sales channel, line SKU snapshot, SA-YYYYMMDD-#### adjustment numbers.

-- Sales channel enum + column. Web checkout invoices have always been WEB-<timestamp>; everything else is POS.
DO $$ BEGIN
  CREATE TYPE "SalesChannel" AS ENUM ('POS', 'WEB');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "salesChannel" "SalesChannel" NOT NULL DEFAULT 'POS';
UPDATE "Transaction" SET "salesChannel" = 'WEB' WHERE "invoiceNumber" LIKE 'WEB-%' AND "salesChannel" = 'POS';

-- Idempotency token so a retried POS sale returns the existing invoice (the number is no longer client-chosen).
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Transaction_idempotencyKey_key" ON "Transaction"("idempotencyKey");

-- Part.oemNumbers, seeded from the legacy single oem value.
ALTER TABLE "Part" ADD COLUMN IF NOT EXISTS "oemNumbers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
UPDATE "Part" SET "oemNumbers" = ARRAY[btrim("oem")]
WHERE btrim(COALESCE("oem", '')) <> '' AND cardinality("oemNumbers") = 0;

-- TransactionItem.sku snapshot, backfilled from the part's current SKU (best available for historical rows).
ALTER TABLE "TransactionItem" ADD COLUMN IF NOT EXISTS "sku" TEXT NOT NULL DEFAULT '';
UPDATE "TransactionItem" ti SET "sku" = p."sku"
FROM "Part" p
WHERE ti."partId" = p."id" AND ti."sku" = '';

-- StockAdjustment.adjustmentNumber: numbered per (UTC) day in createdAt order, then made required + unique.
ALTER TABLE "StockAdjustment" ADD COLUMN IF NOT EXISTS "adjustmentNumber" TEXT;

UPDATE "StockAdjustment" sa SET "adjustmentNumber" = numbered.num
FROM (
  SELECT "id",
         'SA-' || to_char("createdAt", 'YYYYMMDD') || '-' ||
         lpad(row_number() OVER (PARTITION BY to_char("createdAt", 'YYYYMMDD') ORDER BY "createdAt", "id")::text, 4, '0') AS num
  FROM "StockAdjustment"
) numbered
WHERE sa."id" = numbered."id" AND sa."adjustmentNumber" IS NULL;

ALTER TABLE "StockAdjustment" ALTER COLUMN "adjustmentNumber" SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "StockAdjustment_adjustmentNumber_key" ON "StockAdjustment"("adjustmentNumber");
