import { NextRequest, NextResponse } from "next/server";
import { verifyJwtToken } from "@/lib/jwt";
import { resolveDataOwnerId } from "@/lib/guildScope";
import { prisma } from "@/lib/prisma";
import { createLuxorClient, WorkersResponse, LuxorError } from "@/lib/luxor";
import { createBraiinsClient, BraiinsError } from "@/lib/braiins";
import {
  selectRequestedSubaccounts,
  joinSubaccountNames,
} from "@/lib/luxorSubaccounts";
import { pickWorkerForMiner } from "@/lib/luxorWorkerDedupe";
import { simRoute } from "@/lib/simulation/context";
import { loadSimLiveWorker } from "@/lib/simulation/data";

interface WorkersStats {
  activeWorkers: number;
  inactiveWorkers: number;
  totalWorkers: number;
  activePoolNames: string[];
  poolBreakdown?: {
    luxor: {
      activeWorkers: number;
      inactiveWorkers: number;
    };
    braiins: {
      activeWorkers: number;
      inactiveWorkers: number;
    };
  };
}

export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get("token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Verify token and extract user ID
    let userId: string;
    let decoded;
    try {
      decoded = await verifyJwtToken(token);
      // A Guildmember sees the guild's (the Guildmaster's) data.
      userId = await resolveDataOwnerId(decoded);
    } catch (error) {
      console.error("[Workers Stats API] Token verification failed:", error);
      return NextResponse.json({ error: "Invalid token" }, { status: 401 });
    }

    const sim = await simRoute(decoded, async (ctx) => {
      const live = await loadSimLiveWorker(ctx).catch((error) => {
        console.error(
          "[Workers Stats API] Simulated worker fetch failed:",
          error,
        );
        return null;
      });
      const active = live?.status === "ACTIVE" ? 1 : 0;
      const inactive = 1 - active;
      const stats: WorkersStats = {
        activeWorkers: active,
        inactiveWorkers: inactive,
        totalWorkers: 1,
        activePoolNames: ["Luxor"],
        poolBreakdown: {
          luxor: { activeWorkers: active, inactiveWorkers: inactive },
          braiins: { activeWorkers: 0, inactiveWorkers: 0 },
        },
      };
      return NextResponse.json({
        success: true,
        data: stats,
        timestamp: new Date().toISOString(),
      });
    });
    if (sim) return sim;

    console.log(`[Workers Stats API] Fetching workers for user: ${userId}`);

    // Get PoolAuth entries for this user (contains API keys). Which pools
    // are active is determined directly from PoolAuth, not from
    // Miner.poolId - a Braiins/Luxor account is authenticated independently
    // of whether any Miner row happens to be tagged with that pool.
    const poolAuths = await prisma.poolAuth.findMany({
      where: { userId },
      include: { pool: { select: { id: true, name: true } } },
    });

    const luxorAuths = poolAuths.filter((auth) =>
      auth.pool.name.toLowerCase().includes("luxor"),
    );
    const selectedLuxorAuths = selectRequestedSubaccounts(
      luxorAuths.map((a) => ({ id: a.id, authKey: a.authKey })),
      request.nextUrl.searchParams.get("subaccounts"),
    );
    const luxorAuth =
      selectedLuxorAuths.length > 0 ? selectedLuxorAuths[0] : null;
    const braiinsAuth = poolAuths.find((auth) =>
      auth.pool.name.toLowerCase().includes("braiins"),
    );

    const activePoolNames: string[] = [];
    if (luxorAuth) activePoolNames.push("Luxor");
    if (braiinsAuth) activePoolNames.push("Braiins");

    if (poolAuths.length === 0) {
      console.log(
        `[Workers Stats API] User ${userId} has no pool accounts configured`,
      );
      return NextResponse.json({
        success: true,
        data: {
          activeWorkers: 0,
          inactiveWorkers: 0,
          totalWorkers: 0,
          activePoolNames: [],
        },
        timestamp: new Date().toISOString(),
      });
    }

    let totalActiveWorkers = 0;
    let totalInactiveWorkers = 0;
    const luxorStats = { activeWorkers: 0, inactiveWorkers: 0 };
    const braiinsStats = { activeWorkers: 0, inactiveWorkers: 0 };

    // Query Luxor
    if (luxorAuth) {
      try {
        const authKey = joinSubaccountNames(
          selectedLuxorAuths.map((a) => a.authKey),
        );
        const luxorClient = createLuxorClient(authKey);
        const workersData = await luxorClient.request<WorkersResponse>(
          "/pool/workers/BTC",
          {
            subaccount_names: authKey,
            page_number: 1,
            page_size: 1000,
          },
        );

        // Count the user's own miners, as the Miners page does - not every
        // worker in the subaccount: a miner reassigned to another customer
        // stays listed there as INACTIVE. pickWorkerForMiner handles twins
        // left by a move between the selected subaccounts.
        const workers = workersData.workers || [];
        const miners = await prisma.miner.findMany({
          where: { userId, isDeleted: false, pool: { name: "Luxor" } },
          select: { name: true, status: true },
        });
        let active = 0;
        let inactive = 0;
        for (const miner of miners) {
          // The Miners page shows these as their own states, not active or
          // inactive.
          if (
            miner.status === "DEPLOYMENT_IN_PROGRESS" ||
            miner.status === "UNDER_MAINTENANCE"
          ) {
            continue;
          }
          if (pickWorkerForMiner(workers, miner.name)?.status === "ACTIVE") {
            active++;
          } else {
            inactive++;
          }
        }

        console.log(
          `[Workers Stats API] Luxor: ${active} active, ${inactive} inactive`,
        );

        luxorStats.activeWorkers += active;
        luxorStats.inactiveWorkers += inactive;
        totalActiveWorkers += active;
        totalInactiveWorkers += inactive;
      } catch (error) {
        const errorMsg =
          error instanceof LuxorError
            ? `${error.statusCode}: ${error.message}`
            : error instanceof Error
              ? error.message
              : "Unknown error";
        console.error(
          `[Workers Stats API] Error fetching Luxor workers: ${errorMsg}`,
        );
      }
    }

    // Query Braiins workers only if the user has a Braiins miner with us: a
    // miner moved to Luxor stays listed on Braiins as "off" and would count as
    // an extra inactive miner. activePoolNames keeps Braiins for the earnings
    // chart, which still needs the historical Braiins data.
    // shortcut: a user with real Braiins miners plus a dead worker still shows
    // the dead one; match workers to DB miners by name if that comes up.
    const hasBraiinsMiners =
      !!braiinsAuth &&
      (await prisma.miner.count({
        where: { userId, isDeleted: false, pool: { name: "Braiins" } },
      })) > 0;
    if (braiinsAuth && hasBraiinsMiners) {
      try {
        const authKey = braiinsAuth.authKey;
        const braiinsClient = createBraiinsClient(authKey, userId);
        const workers = await braiinsClient.getWorkers();

        // Log all workers returned from Braiins
        console.log(
          `[Workers Stats API] Braiins API returned ${Array.isArray(workers) ? workers.length : 0} workers:`,
        );
        if (Array.isArray(workers)) {
          workers.forEach((w, i) => {
            console.log(`  [${i}] ${w.name} - state: ${w.state}`);
          });
        }

        // Count active and inactive workers
        let active = 0;
        let inactive = 0;

        if (Array.isArray(workers)) {
          for (const worker of workers) {
            // Braiins uses "state" field with values: ok, dis, low, off
            if (worker.state === "ok") {
              active++;
            } else {
              inactive++;
            }
          }
        }

        console.log(
          `[Workers Stats API] Braiins: ${active} active, ${inactive} inactive`,
        );

        braiinsStats.activeWorkers += active;
        braiinsStats.inactiveWorkers += inactive;
        totalActiveWorkers += active;
        totalInactiveWorkers += inactive;
      } catch (error) {
        const errorMsg =
          error instanceof BraiinsError
            ? `${error.statusCode}: ${error.message}`
            : error instanceof Error
              ? error.message
              : "Unknown error";
        console.error(
          `[Workers Stats API] Error fetching Braiins workers: ${errorMsg}`,
        );
      }
    }

    const stats: WorkersStats = {
      activeWorkers: totalActiveWorkers,
      inactiveWorkers: totalInactiveWorkers,
      totalWorkers: totalActiveWorkers + totalInactiveWorkers,
      activePoolNames: activePoolNames,
      poolBreakdown: {
        luxor: luxorStats,
        braiins: braiinsStats,
      },
    };

    console.log(
      `[Workers Stats API] Final stats - Active: ${totalActiveWorkers}, Inactive: ${totalInactiveWorkers}, Active Pools: ${activePoolNames.join(", ")}`,
    );

    return NextResponse.json({
      success: true,
      data: stats,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[Workers Stats API] Error fetching workers stats:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to fetch workers stats",
      },
      { status: 500 },
    );
  }
}
