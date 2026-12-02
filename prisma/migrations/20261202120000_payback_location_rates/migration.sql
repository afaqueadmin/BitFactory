-- CreateTable
CREATE TABLE "payback_location_rates" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "minerModel" TEXT NOT NULL,
    "userId" TEXT,
    "monthlyAmount" DECIMAL(12,2) NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payback_location_rates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payback_location_rates_spaceId_idx" ON "payback_location_rates"("spaceId");

-- CreateIndex
CREATE INDEX "payback_location_rates_userId_idx" ON "payback_location_rates"("userId");

-- One rate per space + model + client, the default (userId NULL) included.
-- Expression index: not expressible in schema.prisma.
CREATE UNIQUE INDEX "payback_location_rates_space_model_user_key" ON "payback_location_rates"("spaceId", "minerModel", COALESCE("userId", ''));

-- AddForeignKey
ALTER TABLE "payback_location_rates" ADD CONSTRAINT "payback_location_rates_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payback_location_rates" ADD CONSTRAINT "payback_location_rates_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
