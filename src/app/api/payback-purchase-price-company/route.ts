import { NextRequest, NextResponse } from "next/server";
import {
  getAuthorizationContext,
  requirePermission,
} from "@/lib/auth/authorization";
import {
  buildPurchasePriceSummary,
  loadCompanyPurchases,
} from "@/lib/services/paybackPurchasePriceService";

export const dynamic = "force-dynamic";

/**
 * GET /api/payback-purchase-price-company
 *
 * The company payback page's BTC view: what BTC was worth when the company
 * bought its machines (hardware procurement history), combined into one
 * price per machine. Same permission as /api/payback-config-company.
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await getAuthorizationContext(request);
    if ("response" in ctx) return ctx.response;
    const denied = requirePermission(ctx, "company_payback.view");
    if (denied) return denied;

    return NextResponse.json({
      success: true,
      data: await buildPurchasePriceSummary(
        "PROCUREMENT",
        await loadCompanyPurchases(),
      ),
    });
  } catch (error) {
    console.error("[Company Payback Purchase Price] Error:", error);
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
