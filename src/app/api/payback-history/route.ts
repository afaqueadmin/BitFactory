import { NextRequest, NextResponse } from "next/server";
import { verifyJwtToken } from "@/lib/jwt";
import { prisma } from "@/lib/prisma";
import {
  getRangeStartDate,
  isPaybackHistoryRange,
  PaybackHistoryRange,
} from "@/lib/helpers/paybackHistoryRange";
import { resolvePaybackAccountType } from "@/lib/helpers/paybackAccountType";
import { resolveDataOwnerId } from "@/lib/guildScope";
import { calculateBreakevenBtcPrice } from "@/lib/helpers/paybackCalculations";
import { resolveRate } from "@/lib/helpers/paybackLocationRates";

/**
 * GET /api/payback-history?range=30D|90D|1Y|ALL&miner=S21PRO|S21XP
 *
 * Historical BTC price vs. Stock/Custom OS breakeven price series for the
 * "Buy BTC vs Mine BTC" chart. Any authenticated user. Reads CLIENT
 * fields by default, or COMPANY fields for self-mining accounts
 * (User.segment === "SELF_MINING") — same rule as /api/payback-config.
 * With &spaceId= (CLIENT only) and a location rate set for it, breakevens
 * are recomputed from each day's stored hashprice with that monthly bill.
 */
export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get("token")?.value;
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let userId: string;
    try {
      const decoded = await verifyJwtToken(token);
      // A Guildmember sees the guild's (the Guildmaster's) data.
      userId = await resolveDataOwnerId(decoded);
    } catch (error) {
      console.error("[Payback History API] Token verification failed:", error);
      return NextResponse.json({ error: "Invalid token" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { segment: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const accountType = resolvePaybackAccountType(user.segment);

    const rangeParam = request.nextUrl.searchParams.get("range");
    const range: PaybackHistoryRange = isPaybackHistoryRange(rangeParam)
      ? rangeParam
      : "30D";

    const minerParam = request.nextUrl.searchParams.get("miner");
    const miner: "S21PRO" | "S21XP" =
      minerParam === "S21XP" ? "S21XP" : "S21PRO";

    const startDate = getRangeStartDate(range);

    const snapshots = await prisma.paybackDailySnapshot.findMany({
      where: startDate ? { date: { gte: startDate } } : {},
      orderBy: { date: "asc" },
    });

    const spaceId = request.nextUrl.searchParams.get("spaceId");
    const locationBill =
      spaceId && accountType === "CLIENT"
        ? resolveRate(
            (
              await prisma.paybackLocationRate.findMany({
                where: {
                  spaceId,
                  minerModel: miner,
                  OR: [{ userId: null }, { userId }],
                },
              })
            ).map((r) => ({ ...r, monthlyAmount: Number(r.monthlyAmount) })),
            spaceId,
            miner,
            userId,
          )
        : null;
    const clientConfig =
      locationBill !== null
        ? await prisma.paybackConfig.findFirst({
            where: { profileType: "CLIENT" },
          })
        : null;
    // Breakeven at the location's bill with that day's reward; the stored
    // value stays when the day has no usable hashprice.
    const atLocationBill = (
      stored: number,
      hashprice: number,
      os: "STOCK" | "CUSTOM",
    ): number => {
      if (locationBill === null || !clientConfig || !(hashprice > 0)) {
        return stored;
      }
      const pro = miner === "S21PRO";
      const th = Number(
        os === "STOCK"
          ? pro
            ? clientConfig.s21proHashrateStockOs
            : clientConfig.s21xpHashrateStockOs
          : pro
            ? clientConfig.s21proHashrateLuxos
            : clientConfig.s21xpHashrateLuxos,
      );
      const commission = Number(
        os === "STOCK"
          ? clientConfig.poolCommissionStockOs
          : clientConfig.poolCommissionLuxos,
      );
      return calculateBreakevenBtcPrice(
        locationBill,
        hashprice,
        th,
        commission,
        stored,
      );
    };

    const data = snapshots.map((snapshot) => {
      const stockOsBreakeven =
        accountType === "SELF_MINING"
          ? miner === "S21XP"
            ? snapshot.companyS21XpStockBreakeven
            : snapshot.companyS21ProStockBreakeven
          : miner === "S21XP"
            ? snapshot.clientS21XpStockBreakeven
            : snapshot.clientS21ProStockBreakeven;

      const customOsBreakeven =
        accountType === "SELF_MINING"
          ? miner === "S21XP"
            ? snapshot.companyS21XpCustomBreakeven
            : snapshot.companyS21ProCustomBreakeven
          : miner === "S21XP"
            ? snapshot.clientS21XpCustomBreakeven
            : snapshot.clientS21ProCustomBreakeven;

      return {
        date: snapshot.date.toISOString().slice(0, 10),
        btcPriceUsd: Number(snapshot.btcCloseUsd),
        stockOsBreakeven: atLocationBill(
          Number(stockOsBreakeven),
          Number(snapshot.hashpriceBtcPerPhDay),
          "STOCK",
        ),
        customOsBreakeven: atLocationBill(
          Number(customOsBreakeven),
          Number(snapshot.hashpriceBtcPerPhDay),
          "CUSTOM",
        ),
        hashpriceBtcPerPhDay: Number(snapshot.hashpriceBtcPerPhDay),
      };
    });

    return NextResponse.json({
      success: true,
      range,
      miner,
      accountType,
      data,
    });
  } catch (error) {
    console.error("[Payback History API] Error:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to fetch payback history",
      },
      { status: 500 },
    );
  }
}
