import { NextRequest, NextResponse } from "next/server";
import { verifyJwtToken } from "@/lib/jwt";
import { resolveDataOwnerId } from "@/lib/guildScope";
import { prisma } from "@/lib/prisma";
import { resolvePaybackAccountType } from "@/lib/helpers/paybackAccountType";
import { isSimulatedRole } from "@/lib/simulation/config";
import { loadSimStart } from "@/lib/simulation/context";
import {
  buildPurchasePriceSummary,
  loadClientPurchases,
  loadCompanyPurchases,
} from "@/lib/services/paybackPurchasePriceService";
import { noPurchaseSummary } from "@/lib/helpers/paybackPurchasePrice";

export const dynamic = "force-dynamic";

/**
 * GET /api/payback-purchase-price
 *
 * The BTC/USD price the payback page's BTC view prices the machine at: what
 * BTC was worth when the machines were bought, combined into one price per
 * machine. Same account rule as /api/payback-config:
 * - client: their paid Hardware Sales invoices
 * - self-mining (User.segment SELF_MINING): the company procurement history
 * - simulated account without real paid invoices: its simulation start
 * source NONE (effectivePrice null) means no purchase was found; the page
 * then uses today's live price.
 */
export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get("token")?.value;
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let userId: string;
    let role: string;
    try {
      const decoded = await verifyJwtToken(token);
      // A Guildmember sees the guild's (the Guildmaster's) data.
      userId = await resolveDataOwnerId(decoded);
      role = decoded.role;
    } catch (error) {
      console.error(
        "[Payback Purchase Price] Token verification failed:",
        error,
      );
      return NextResponse.json({ error: "Invalid token" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { segment: true },
    });
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (resolvePaybackAccountType(user.segment) === "SELF_MINING") {
      return NextResponse.json({
        success: true,
        data: await buildPurchasePriceSummary(
          "PROCUREMENT",
          await loadCompanyPurchases(),
        ),
      });
    }

    let summary = await buildPurchasePriceSummary(
      "INVOICES",
      await loadClientPurchases(userId),
    );

    if (summary.source === "NONE" && isSimulatedRole(role)) {
      const since = await loadSimStart(userId);
      summary = since
        ? await buildPurchasePriceSummary("SIMULATION", [
            { date: since, machines: 1 },
          ])
        : noPurchaseSummary();
    }

    return NextResponse.json({ success: true, data: summary });
  } catch (error) {
    console.error("[Payback Purchase Price] Error:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load the purchase price",
      },
      { status: 500 },
    );
  }
}
