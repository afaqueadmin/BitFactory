import { NextRequest, NextResponse } from "next/server";
import {
  getAuthorizationContext,
  requirePermission,
} from "@/lib/auth/authorization";
import { prisma } from "@/lib/prisma";
import type { Role } from "@prisma/client";
import { isMinerModel } from "@/lib/helpers/paybackLocationRates";

// Accounts that open the client payback page with their own data (a
// Guildmember sees their Guildmaster's).
const RATE_ROLES: Role[] = ["CLIENT", "GUILDMASTER", "SIMULATED"];

const loadRates = async (userId: string | null) => {
  const [spaces, rows] = await Promise.all([
    prisma.space.findMany({
      select: { id: true, name: true, location: true },
      orderBy: { name: "asc" },
    }),
    prisma.paybackLocationRate.findMany({
      where: { OR: [{ userId: null }, ...(userId ? [{ userId }] : [])] },
      select: {
        spaceId: true,
        minerModel: true,
        userId: true,
        monthlyAmount: true,
      },
    }),
  ]);
  const plain = rows.map((r) => ({
    spaceId: r.spaceId,
    minerModel: r.minerModel,
    monthlyAmount: Number(r.monthlyAmount),
    isDefault: r.userId === null,
  }));
  return {
    spaces,
    defaults: plain.filter((r) => r.isDefault),
    overrides: plain.filter((r) => !r.isDefault),
  };
};

/**
 * GET /api/admin/payback-location-rates?userId=
 *
 * Every Space with its default CLIENT payback rates (monthly bill per miner
 * model), plus the given client's own rates when userId is set.
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await getAuthorizationContext(request);
    if ("response" in ctx) return ctx.response;
    const denied = requirePermission(ctx, "customer_payback.view");
    if (denied) return denied;

    const userId = request.nextUrl.searchParams.get("userId") || null;
    // Client picker list. Served here so the settings page needs only the
    // payback permission, not customers.view.
    const clients = await prisma.user.findMany({
      where: {
        role: { in: RATE_ROLES },
        isDeleted: false,
        // Self-mining accounts use the COMPANY profile, not these rates.
        OR: [{ segment: null }, { segment: { not: "SELF_MINING" } }],
      },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({
      success: true,
      data: { ...(await loadRates(userId)), clients },
    });
  } catch (error) {
    console.error("[Payback Location Rates API] GET error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch location rates" },
      { status: 500 },
    );
  }
}

/**
 * PUT /api/admin/payback-location-rates
 * Body: { userId: string | null, rates: [{ spaceId, minerModel, monthlyAmount: number | null }] }
 *
 * Sets (or with null, clears) each listed rate for the defaults (userId
 * null) or for one client. Rates not listed are left alone.
 */
export async function PUT(request: NextRequest) {
  try {
    const ctx = await getAuthorizationContext(request);
    if ("response" in ctx) return ctx.response;
    const denied = requirePermission(ctx, "customer_payback.edit_settings");
    if (denied) return denied;

    const body = await request.json().catch(() => null);
    const userId: string | null =
      typeof body?.userId === "string" && body.userId ? body.userId : null;
    if (!Array.isArray(body?.rates) || body.rates.length === 0) {
      return NextResponse.json({ error: "rates is required" }, { status: 400 });
    }

    const rates: Array<{
      spaceId: string;
      minerModel: string;
      monthlyAmount: number | null;
    }> = [];
    for (const r of body.rates) {
      const amount =
        r?.monthlyAmount === null || r?.monthlyAmount === ""
          ? null
          : Number(r?.monthlyAmount);
      if (
        typeof r?.spaceId !== "string" ||
        !isMinerModel(r?.minerModel) ||
        (amount !== null && (!Number.isFinite(amount) || amount < 0))
      ) {
        return NextResponse.json(
          { error: "Each rate needs a space, a model and an amount ≥ 0" },
          { status: 400 },
        );
      }
      rates.push({
        spaceId: r.spaceId,
        minerModel: r.minerModel,
        monthlyAmount: amount,
      });
    }

    const spaceIds = [...new Set(rates.map((r) => r.spaceId))];
    const found = await prisma.space.count({ where: { id: { in: spaceIds } } });
    if (found !== spaceIds.length) {
      return NextResponse.json({ error: "Unknown location" }, { status: 400 });
    }
    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      });
      if (!user || !RATE_ROLES.includes(user.role)) {
        return NextResponse.json(
          { error: "Rates can only be set for client accounts" },
          { status: 400 },
        );
      }
    }

    await prisma.$transaction(
      rates.flatMap((r) => [
        prisma.paybackLocationRate.deleteMany({
          where: { spaceId: r.spaceId, minerModel: r.minerModel, userId },
        }),
        ...(r.monthlyAmount === null
          ? []
          : [
              prisma.paybackLocationRate.create({
                data: {
                  spaceId: r.spaceId,
                  minerModel: r.minerModel,
                  userId,
                  monthlyAmount: r.monthlyAmount,
                  updatedById: ctx.userId,
                },
              }),
            ]),
      ]),
    );

    console.log(
      `[Payback Location Rates API] ${rates.length} rate(s) for ${userId ?? "defaults"} saved by ${ctx.userId}`,
    );
    return NextResponse.json({ success: true, data: await loadRates(userId) });
  } catch (error) {
    console.error("[Payback Location Rates API] PUT error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to save location rates" },
      { status: 500 },
    );
  }
}
