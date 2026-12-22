-- Payback location rates v3: a display-only Hosting Charges ($/kWh) per
-- location, miner model and (CLIENT only) client, alongside the existing
-- monthly bill and machine cost. The app enforces that Hosting Charges and
-- the monthly bill are saved and cleared together (they describe the same
-- contracted rate); the DB-level "has a value" CHECK is left as-is
-- (monthlyAmount or machineCost set) so existing rows - which have a bill
-- but no hostingRate yet, the column being new - aren't rejected.

-- AlterTable
ALTER TABLE "payback_location_rates" ADD COLUMN "hostingRate" DECIMAL(10,5);
