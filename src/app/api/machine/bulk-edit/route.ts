import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Decimal } from "@prisma/client/runtime/library";
import {
  getAuthorizationContext,
  requirePermission,
} from "@/lib/auth/authorization";
import { AuditAction } from "@prisma/client";
import {
  parseWarrantyDateInput,
  WARRANTY_DATE_ERROR,
} from "@/lib/minerWarranty";

interface BulkEditRequest {
  minerIds: string[];
  updates: {
    spaceId?: string;
    rate_per_kwh?: number | string;
    benchmarkHashrate?: number | string;
    status?: "AUTO" | "DEPLOYMENT_IN_PROGRESS" | "UNDER_MAINTENANCE";
    poolId?: string | null;
    warrantyExpiresAt?: string | null;
  };
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const ctx = await getAuthorizationContext(req);
    if ("response" in ctx) return ctx.response;
    const denied = requirePermission(ctx, "miners.edit");
    if (denied) return denied;
    const userId = ctx.userId;

    const body: BulkEditRequest = await req.json();
    const { minerIds, updates } = body;

    // Validate input
    if (!Array.isArray(minerIds) || minerIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "minerIds must be a non-empty array",
        },
        { status: 400 },
      );
    }

    if (!updates || Object.keys(updates).length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "updates object must contain at least one field",
        },
        { status: 400 },
      );
    }

    // Validate rate if provided
    if (updates.rate_per_kwh !== undefined) {
      const rate = Number(updates.rate_per_kwh);
      if (isNaN(rate) || rate <= 0) {
        return NextResponse.json(
          {
            success: false,
            error: "rate_per_kwh must be a positive number",
          },
          { status: 400 },
        );
      }
    }

    // Validate benchmarkHashrate if provided
    if (updates.benchmarkHashrate !== undefined) {
      const benchmark = Number(updates.benchmarkHashrate);
      if (isNaN(benchmark) || benchmark < 0) {
        return NextResponse.json(
          {
            success: false,
            error: "benchmarkHashrate must be zero or a positive number",
          },
          { status: 400 },
        );
      }
    }

    // Validate status if provided
    if (updates.status !== undefined) {
      if (
        !["AUTO", "DEPLOYMENT_IN_PROGRESS", "UNDER_MAINTENANCE"].includes(
          updates.status,
        )
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              "status must be AUTO, DEPLOYMENT_IN_PROGRESS, or UNDER_MAINTENANCE",
          },
          { status: 400 },
        );
      }
    }

    // Validate warrantyExpiresAt if provided
    let warrantyExpiresAtValue: Date | null | undefined;
    if (updates.warrantyExpiresAt !== undefined) {
      const parsedWarranty = parseWarrantyDateInput(updates.warrantyExpiresAt);
      if (parsedWarranty === "invalid") {
        return NextResponse.json(
          { success: false, error: WARRANTY_DATE_ERROR },
          { status: 400 },
        );
      }
      warrantyExpiresAtValue = parsedWarranty;
    }

    // Validate poolId if provided
    if (updates.poolId !== undefined && updates.poolId !== null) {
      if (typeof updates.poolId !== "string") {
        return NextResponse.json(
          {
            success: false,
            error: "poolId must be a string or null",
          },
          { status: 400 },
        );
      }

      const pool = await prisma.pool.findUnique({
        where: { id: updates.poolId },
      });

      if (!pool) {
        return NextResponse.json(
          {
            success: false,
            error: "Pool not found",
          },
          { status: 404 },
        );
      }
    }

    // Verify all miners exist
    const existingMiners = await prisma.miner.findMany({
      where: {
        id: { in: minerIds },
      },
      select: { id: true, spaceId: true, poolId: true, isDeleted: true },
    });

    if (existingMiners.length !== minerIds.length) {
      return NextResponse.json(
        {
          success: false,
          error: "One or more miners not found",
        },
        { status: 404 },
      );
    }

    // Deleted miners (e.g. included with "Show Deleted" on) are skipped, the
    // same as bulk delete - a single-miner PUT refuses to edit them too.
    const liveMiners = existingMiners.filter((miner) => !miner.isDeleted);
    const liveMinerIds = liveMiners.map((miner) => miner.id);
    const skippedCount = existingMiners.length - liveMiners.length;

    if (liveMiners.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "All selected miners are deleted",
        },
        { status: 400 },
      );
    }

    // Verify space exists if provided
    if (updates.spaceId) {
      const space = await prisma.space.findUnique({
        where: { id: updates.spaceId },
      });

      if (!space) {
        return NextResponse.json(
          {
            success: false,
            error: "Space not found",
          },
          { status: 404 },
        );
      }
    }

    // Process bulk update
    const updateData: Record<string, unknown> = {};

    // Add fields to update
    if (updates.spaceId !== undefined) {
      updateData.spaceId = updates.spaceId;
    }
    if (updates.status !== undefined) {
      updateData.status = updates.status;
    }
    if (updates.poolId !== undefined) {
      updateData.poolId = updates.poolId;
    }
    if (warrantyExpiresAtValue !== undefined) {
      updateData.warrantyExpiresAt = warrantyExpiresAtValue;
    }

    // Miners actually moving to a different (non-null) pool get a pool
    // history entry, same as a single-miner PUT
    const newPoolId = updates.poolId ?? null;
    const poolChangedMinerIds = newPoolId
      ? liveMiners
          .filter((miner) => miner.poolId !== newPoolId)
          .map((miner) => miner.id)
      : [];

    // Update all miners, together with their audit and pool history entries
    const hasDirectFieldChanges = Object.keys(updateData).length > 0;
    await prisma.$transaction([
      prisma.miner.updateMany({
        where: { id: { in: liveMinerIds }, isDeleted: false },
        data: { ...updateData, updatedById: userId },
      }),
      ...(hasDirectFieldChanges
        ? [
            prisma.auditLog.createMany({
              data: liveMinerIds.map((minerId) => ({
                action: AuditAction.MINER_UPDATED,
                entityType: "Miner",
                entityId: minerId,
                userId,
                description: "Miner updated (bulk edit)",
                changes: JSON.stringify(updateData),
              })),
            }),
          ]
        : []),
      ...(newPoolId && poolChangedMinerIds.length > 0
        ? [
            prisma.minerPoolHistory.createMany({
              data: poolChangedMinerIds.map((minerId) => ({
                minerId,
                poolId: newPoolId,
                createdById: userId,
              })),
            }),
            prisma.auditLog.createMany({
              data: poolChangedMinerIds.map((minerId) => ({
                action: AuditAction.MINER_POOL_CHANGED,
                entityType: "Miner",
                entityId: minerId,
                userId,
                description: "Miner reassigned to a different pool (bulk edit)",
              })),
            }),
          ]
        : []),
    ]);

    // Handle rate history updates
    if (updates.rate_per_kwh !== undefined) {
      const rateDecimal = new Decimal(Number(updates.rate_per_kwh).toFixed(6));

      // Latest rate per miner in one query, then batch the inserts
      const latestRates = await prisma.minerRateHistory.findMany({
        where: { minerId: { in: liveMinerIds } },
        orderBy: [{ minerId: "asc" }, { createdAt: "desc" }],
        distinct: ["minerId"],
        select: { minerId: true, rate_per_kwh: true },
      });
      const latestByMiner = new Map(latestRates.map((r) => [r.minerId, r]));
      // Only create new history entries where the rate differs
      const changedIds = liveMinerIds.filter((minerId) => {
        const latest = latestByMiner.get(minerId);
        return !latest || !latest.rate_per_kwh.equals(rateDecimal);
      });
      if (changedIds.length > 0) {
        await prisma.$transaction([
          prisma.minerRateHistory.createMany({
            data: changedIds.map((minerId) => ({
              minerId,
              rate_per_kwh: rateDecimal,
              createdById: userId,
            })),
          }),
          prisma.auditLog.createMany({
            data: changedIds.map((minerId) => ({
              action: AuditAction.MINER_RATE_CHANGED,
              entityType: "Miner",
              entityId: minerId,
              userId,
              description: `Electricity rate changed to ${rateDecimal}/kWh (bulk edit)`,
            })),
          }),
        ]);
      }
    }

    // Handle benchmark hashrate history updates
    if (updates.benchmarkHashrate !== undefined) {
      const benchmarkDecimal = new Decimal(
        Number(updates.benchmarkHashrate).toFixed(2),
      );

      const latestBenchmarks = await prisma.minerHashrateBenchmark.findMany({
        where: { minerId: { in: liveMinerIds } },
        orderBy: [{ minerId: "asc" }, { createdAt: "desc" }],
        distinct: ["minerId"],
        select: { minerId: true, benchmarkHashrate: true },
      });
      const latestByMiner = new Map(
        latestBenchmarks.map((r) => [r.minerId, r]),
      );
      const changedIds = liveMinerIds.filter((minerId) => {
        const latest = latestByMiner.get(minerId);
        return !latest || !latest.benchmarkHashrate.equals(benchmarkDecimal);
      });
      if (changedIds.length > 0) {
        await prisma.$transaction([
          prisma.minerHashrateBenchmark.createMany({
            data: changedIds.map((minerId) => ({
              minerId,
              benchmarkHashrate: benchmarkDecimal,
              createdById: userId,
            })),
          }),
          prisma.auditLog.createMany({
            data: changedIds.map((minerId) => ({
              action: AuditAction.MINER_HASHRATE_BENCHMARK_SET,
              entityType: "Miner",
              entityId: minerId,
              userId,
              description: `Hashrate benchmark set to ${benchmarkDecimal} TH/s (bulk edit)`,
            })),
          }),
        ]);
      }
    }

    // Fetch updated miners
    const updatedMiners = await prisma.miner.findMany({
      where: { id: { in: liveMinerIds } },
      include: {
        hardware: { select: { model: true } },
        space: { select: { name: true } },
        rateHistory: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { rate_per_kwh: true },
        },
        hashrateBenchmarks: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { benchmarkHashrate: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Transform for response
    const transformedMiners = updatedMiners.map((miner) => ({
      id: miner.id,
      name: miner.name,
      hardwareName: miner.hardware.model,
      spaceName: miner.space.name,
      status: miner.status,
      rate_per_kwh: miner.rateHistory[0]?.rate_per_kwh
        ? Number(miner.rateHistory[0].rate_per_kwh)
        : null,
      benchmarkHashrate: miner.hashrateBenchmarks[0]?.benchmarkHashrate
        ? Number(miner.hashrateBenchmarks[0].benchmarkHashrate)
        : null,
      createdAt: miner.createdAt,
    }));

    return NextResponse.json({
      success: true,
      data: {
        updatedCount: updatedMiners.length,
        skippedCount,
        miners: transformedMiners,
      },
    });
  } catch (error) {
    console.error("Bulk edit error:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Internal server error",
      },
      { status: 500 },
    );
  }
}
