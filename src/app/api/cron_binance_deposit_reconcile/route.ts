import { NextRequest, NextResponse } from "next/server";
import { InvoiceStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { waitForDatabase } from "@/lib/services/cronRetry";
import { sendCronFailureEmail } from "@/lib/email";
import { getUserBinanceSubaccount } from "@/lib/binanceSubaccounts";
import {
  ALLOWED_COINS,
  ALLOWED_NETWORKS,
  reconcileInvoiceDeposit,
} from "@/lib/binanceDepositReconcile";
import { disableReconcileSchedule } from "@/lib/binanceReconcileSchedule";

export const maxDuration = 60;

// Same window as the checkout start time is reused for (binance-subaccount route).
const CHECKOUT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Checkouts from the last 24 hours that are still waiting for payment. */
function unsettledCheckouts() {
  return {
    binanceCheckoutStartedAt: {
      gte: new Date(Date.now() - CHECKOUT_WINDOW_MS),
    },
    status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE] },
  };
}

/**
 * GET /api/cron_binance_deposit_reconcile
 *
 * Vercel schedule endpoint, protected by CRON_SECRET. Opening a checkout
 * enables it (every 5 minutes for 30 minutes); it disables itself once no
 * checkout is left unsettled. Settles
 * Binance checkouts whose payer stopped polling (browser closed, offline,
 * power loss) before or after paying: for each invoice with a checkout
 * started in the last 24 hours that is not yet paid, it runs the same deposit
 * matching as GET /api/checkSubAccountDeposit.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    await waitForDatabase("cron_binance_deposit_reconcile");

    // Oldest checkout first so deposits are claimed in the order payers paid.
    const invoices = await prisma.invoice.findMany({
      where: unsettledCheckouts(),
      orderBy: { binanceCheckoutStartedAt: "asc" },
    });

    let checked = 0;
    let paid = 0;
    let processing = 0;
    let failed = 0;

    for (const invoice of invoices) {
      checked++;
      let settled = false;
      // A concurrent poll may settle it first; the status guard in the
      // shared function makes that a no-op rather than a double payment.
      for (const coin of ALLOWED_COINS) {
        if (settled) break;
        const sub = await getUserBinanceSubaccount(invoice.userId, coin);
        if (!sub) continue;
        for (const network of ALLOWED_NETWORKS) {
          try {
            const result = await reconcileInvoiceDeposit(
              invoice,
              sub,
              coin,
              network,
              invoice.userId,
            );
            if (result.paid) paid++;
            if (result.processing) processing++;
            if (result.paid || result.processing) {
              settled = true;
              break;
            }
          } catch (error) {
            failed++;
            console.error(
              `[Binance Deposit Reconcile Cron] invoice ${invoice.id} ${coin}/${network} -`,
              error,
            );
          }
        }
      }
    }

    // Counted again here to include checkouts opened while this run was busy.
    const pending = await prisma.invoice.count({ where: unsettledCheckouts() });
    if (pending === 0) await disableReconcileSchedule();

    console.log(
      `[Binance Deposit Reconcile Cron] checked=${checked} paid=${paid} processing=${processing} failed=${failed}`,
    );
    return NextResponse.json({
      success: true,
      checked,
      paid,
      processing,
      failed,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[Binance Deposit Reconcile Cron] fatal -", error);
    await sendCronFailureEmail(
      "cron_binance_deposit_reconcile",
      message,
      "admin",
    );
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 },
    );
  }
}
