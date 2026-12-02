-- Payback location rates v2: per-profile rows (CLIENT / COMPANY) and an
-- optional machine cost next to the monthly bill. Existing rows become
-- CLIENT rows with only a monthly bill, i.e. unchanged behaviour.

-- AlterTable
ALTER TABLE "payback_location_rates" ADD COLUMN     "machineCost" DECIMAL(12,2),
ADD COLUMN     "profileType" "PaybackProfileType" NOT NULL DEFAULT 'CLIENT',
ALTER COLUMN "monthlyAmount" DROP NOT NULL;

-- A row always carries at least one value.
ALTER TABLE "payback_location_rates" ADD CONSTRAINT "payback_location_rates_has_value_check" CHECK ("monthlyAmount" IS NOT NULL OR "machineCost" IS NOT NULL);

-- One row per profile + space + model + client, the default (userId NULL)
-- included, so COMPANY and CLIENT rows never collide.
DROP INDEX "payback_location_rates_space_model_user_key";
CREATE UNIQUE INDEX "payback_location_rates_profile_space_model_user_key" ON "payback_location_rates"("profileType", "spaceId", "minerModel", COALESCE("userId", ''));
