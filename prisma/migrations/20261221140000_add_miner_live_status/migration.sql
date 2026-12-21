-- CreateTable
CREATE TABLE "miner_live_status" (
    "id" TEXT NOT NULL,
    "minerId" TEXT NOT NULL,
    "pool" TEXT NOT NULL,
    "lastStatus" TEXT NOT NULL,
    "downSince" TIMESTAMP(3),
    "lastNotifiedAt" TIMESTAMP(3),
    "resolvedNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "miner_live_status_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "miner_live_status_minerId_key" ON "miner_live_status"("minerId");

-- CreateIndex
CREATE INDEX "miner_live_status_lastStatus_idx" ON "miner_live_status"("lastStatus");

-- AddForeignKey
ALTER TABLE "miner_live_status" ADD CONSTRAINT "miner_live_status_minerId_fkey" FOREIGN KEY ("minerId") REFERENCES "miners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
