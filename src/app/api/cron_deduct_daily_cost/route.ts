import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendCronRunSuccessfulEmail } from "@/lib/email";

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", {
      status: 401,
    });
  }
  console.log("Cron Job Ran at", new Date());
  try {
    // Get all miners for all users with their associated user IDs
    const allMiners = await prisma.miner.findMany({
      where: { isDeleted: false },
      include: {
        hardware: {
          select: {
            model: true,
            powerUsage: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    // Group miners by userId and calculate costs
    const userMinersMap = new Map<
      string,
      Array<{
        id: string;
        name: string;
        model: string;
        status: string;
        powerUsage: number;
      }>
    >();

    for (const miner of allMiners) {
      if (!userMinersMap.has(miner.userId)) {
        userMinersMap.set(miner.userId, []);
      }
      userMinersMap.get(miner.userId)!.push({
        id: miner.id,
        name: miner.name,
        model: miner.hardware?.model || "Unknown",
        status: miner.status,
        powerUsage: miner.hardware?.powerUsage || 0,
      });
    }

    // Latest rate per miner in ONE query (was one query per AUTO miner)
    const autoMinerIds = allMiners
      .filter((m) => m.status === "AUTO")
      .map((m) => m.id);
    const latestRates = autoMinerIds.length
      ? await prisma.minerRateHistory.findMany({
          where: { minerId: { in: autoMinerIds } },
          orderBy: [{ minerId: "asc" }, { createdAt: "desc" }],
          distinct: ["minerId"],
          select: { minerId: true, rate_per_kwh: true },
        })
      : [];
    const latestRateByMiner = new Map(latestRates.map((r) => [r.minerId, r]));

    // Process each user's miners
    const results = [];

    for (const [userId, userMiners] of userMinersMap) {
      // Calculate total consumption and daily cost for this user
      let totalConsumption = 0;
      let totalDailyCost = 0;

      for (const miner of userMiners) {
        // Only count AUTO miners for consumption and cost
        if (miner.status === "AUTO") {
          const latestMinerRate = latestRateByMiner.get(miner.id);

          const ratePerKwh = latestMinerRate
            ? Number(latestMinerRate.rate_per_kwh)
            : 0;

          if (ratePerKwh === 0) {
            console.warn(
              `[Cron] Warning: No rate history found for miner ${miner.id} (${miner.name}), using 0`,
            );
          }

          // powerUsage is already in kW
          totalConsumption += miner.powerUsage * 24; // kWh consumed per day
          totalDailyCost += miner.powerUsage * ratePerKwh * 24; // daily cost
        }
      }
      totalDailyCost = Number(
        (Math.round(totalDailyCost * 100) / 100).toFixed(2),
      );
      // Create an entry in cost_payments table
      if (totalDailyCost > 0) {
        const costPayment = await prisma.costPayment.create({
          data: {
            userId,
            amount: -totalDailyCost, // negative because it's a charge
            consumption: totalConsumption,
            type: "ELECTRICITY_CHARGES",
          },
        });

        results.push({
          userId,
          minerCount: userMiners.length,
          totalConsumption,
          totalDailyCost,
          costPaymentId: costPayment.id,
        });
      }
    }
    const totalUsersProcessed = results.length;

    // Send success email summary
    const emailResult = await sendCronRunSuccessfulEmail(totalUsersProcessed);

    return NextResponse.json({
      success: true,
      totalUsersProcessed,
      results,
      emailSent: emailResult.success,
    });
  } catch (error) {
    console.error("Error processing daily costs:", error);
    return NextResponse.json(
      { error: `Failed to process daily costs: ${error}` },
      { status: 500 },
    );
  }
}
