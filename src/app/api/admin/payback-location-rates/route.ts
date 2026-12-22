import { NextRequest, NextResponse } from "next/server";
import {
  getAuthorizationContext,
  requirePermission,
} from "@/lib/auth/authorization";
import { prisma } from "@/lib/prisma";
import type { Role } from "@prisma/client";
import {
  billHostingMismatch,
  isMinerModel,
  isRateProfile,
  PaybackRateField,
  PaybackRateProfile,
} from "@/lib/helpers/paybackLocationRates";

// Accounts that open the client payback page with their own data (a
// Guildmember sees their Guildmaster's).
const RATE_ROLES: Role[] = ["CLIENT", "GUILDMASTER", "SIMULATED"];
const FIELDS: PaybackRateField[] = [
  "monthlyAmount",
  "machineCost",
  "hostingRate",
];

// Hosting Charges and the monthly bill must be saved (or cleared) together;
// a mismatch is a 400, not the generic 500 the outer catch returns.
class RateValidationError extends Error {}

const PERMISSIONS = {
  CLIENT: {
    view: "customer_payback.view",
    edit: "customer_payback.edit_settings",
  },
  COMPANY: {
    view: "company_payback.view",
    edit: "company_payback.edit_settings",
  },
} as const;

const toNumber = (value: unknown): number | null =>
  value === null ? null : Number(value);

const loadRates = async (
  profile: PaybackRateProfile,
  userId: string | null,
) => {
  const [spaces, rows] = await Promise.all([
    prisma.space.findMany({
      select: { id: true, name: true, location: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.paybackLocationRate.findMany({
      where: {
        profileType: profile,
        OR: [{ userId: null }, ...(userId ? [{ userId }] : [])],
      },
      select: {
        spaceId: true,
        minerModel: true,
        userId: true,
        monthlyAmount: true,
        machineCost: true,
        hostingRate: true,
      },
    }),
  ]);
  const plain = rows.map((r) => ({
    spaceId: r.spaceId,
    minerModel: r.minerModel,
    monthlyAmount: toNumber(r.monthlyAmount),
    machineCost: toNumber(r.machineCost),
    hostingRate: toNumber(r.hostingRate),
    isDefault: r.userId === null,
  }));
  return {
    spaces,
    defaults: plain.filter((r) => r.isDefault),
    overrides: plain.filter((r) => !r.isDefault),
  };
};

/**
 * GET /api/admin/payback-location-rates?profile=CLIENT|COMPANY&userId=
 *
 * Every Space with that profile's default payback values (monthly bill and
 * machine cost per miner model), plus - CLIENT only - one client's own
 * values when userId is set, and the client picker list.
 */
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const profileParam = params.get("profile") ?? "CLIENT";
    if (!isRateProfile(profileParam)) {
      return NextResponse.json({ error: "Unknown profile" }, { status: 400 });
    }
    const profile = profileParam;

    const ctx = await getAuthorizationContext(request);
    if ("response" in ctx) return ctx.response;
    const denied = requirePermission(ctx, PERMISSIONS[profile].view);
    if (denied) return denied;

    if (profile === "COMPANY") {
      return NextResponse.json({
        success: true,
        data: await loadRates("COMPANY", null),
      });
    }

    const userId = params.get("userId") || null;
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
      data: { ...(await loadRates("CLIENT", userId)), clients },
    });
  } catch (error) {
    console.error("[Payback Location Rates API] GET error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch location rates" },
      { status: 500 },
    );
  }
}

type Cell = {
  spaceId: string;
  minerModel: string;
} & Partial<Record<PaybackRateField, number | null>>;

/**
 * PUT /api/admin/payback-location-rates
 * Body: { profile: "CLIENT" | "COMPANY", userId: string | null,
 *         rates: [{ spaceId, minerModel, monthlyAmount?, machineCost?,
 *                    hostingRate? }] }
 *
 * Per cell and field: a number sets it, null clears it, a missing field is
 * left alone. A row with every value cleared is deleted. monthlyAmount and
 * hostingRate must end up both set or both null on the same row (400
 * otherwise); machineCost is independent. COMPANY rates have no client
 * (userId must be null). Cells not listed are left alone.
 */
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const profile = body?.profile ?? "CLIENT";
    if (!isRateProfile(profile)) {
      return NextResponse.json({ error: "Unknown profile" }, { status: 400 });
    }

    const ctx = await getAuthorizationContext(request);
    if ("response" in ctx) return ctx.response;
    const denied = requirePermission(ctx, PERMISSIONS[profile].edit);
    if (denied) return denied;

    const userId: string | null =
      typeof body?.userId === "string" && body.userId ? body.userId : null;
    if (profile === "COMPANY" && userId) {
      return NextResponse.json(
        { error: "Company rates are not set per account" },
        { status: 400 },
      );
    }
    if (!Array.isArray(body?.rates) || body.rates.length === 0) {
      return NextResponse.json({ error: "rates is required" }, { status: 400 });
    }

    const cells: Cell[] = [];
    for (const r of body.rates) {
      if (typeof r?.spaceId !== "string" || !isMinerModel(r?.minerModel)) {
        return NextResponse.json(
          { error: "Each rate needs a location and a miner model" },
          { status: 400 },
        );
      }
      const cell: Cell = { spaceId: r.spaceId, minerModel: r.minerModel };
      for (const field of FIELDS) {
        if (r[field] === undefined) continue;
        const value =
          r[field] === null || r[field] === "" ? null : Number(r[field]);
        if (value !== null && (!Number.isFinite(value) || value < 0)) {
          return NextResponse.json(
            { error: "Amounts must be numbers ≥ 0" },
            { status: 400 },
          );
        }
        cell[field] = value;
      }
      cells.push(cell);
    }

    const spaceIds = [...new Set(cells.map((c) => c.spaceId))];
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

    await prisma.$transaction(async (tx) => {
      for (const cell of cells) {
        const key = {
          profileType: profile,
          spaceId: cell.spaceId,
          minerModel: cell.minerModel,
          userId,
        };
        const existing = await tx.paybackLocationRate.findFirst({
          where: key,
          select: {
            id: true,
            monthlyAmount: true,
            machineCost: true,
            hostingRate: true,
          },
        });
        const next = Object.fromEntries(
          FIELDS.map((field) => [
            field,
            cell[field] !== undefined
              ? cell[field]
              : toNumber(existing?.[field] ?? null),
          ]),
        ) as Record<PaybackRateField, number | null>;
        if (billHostingMismatch(next.monthlyAmount, next.hostingRate)) {
          throw new RateValidationError(
            "Hosting Charges and Monthly Bill must be set, or cleared, together for this location and model.",
          );
        }
        const empty = FIELDS.every((field) => next[field] === null);
        if (existing && empty) {
          await tx.paybackLocationRate.delete({ where: { id: existing.id } });
        } else if (existing) {
          await tx.paybackLocationRate.update({
            where: { id: existing.id },
            data: { ...next, updatedById: ctx.userId },
          });
        } else if (!empty) {
          await tx.paybackLocationRate.create({
            data: { ...key, ...next, updatedById: ctx.userId },
          });
        }
      }
    });

    console.log(
      `[Payback Location Rates API] ${cells.length} ${profile} cell(s) for ${userId ?? "defaults"} saved by ${ctx.userId}`,
    );
    return NextResponse.json({
      success: true,
      data: await loadRates(profile, userId),
    });
  } catch (error) {
    if (error instanceof RateValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("[Payback Location Rates API] PUT error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to save location rates" },
      { status: 500 },
    );
  }
}
