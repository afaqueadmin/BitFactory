import { NextRequest, NextResponse } from "next/server";
import { InvoiceStatus } from "@prisma/client";
import { getInvoiceForPayer } from "@/lib/accounting/invoicePayerAccess";
import { getUserBinanceSubaccount } from "@/lib/binanceSubaccounts";
import {
  ALLOWED_COINS,
  ALLOWED_NETWORKS,
  BinanceDepositFetchError,
  reconcileInvoiceDeposit,
} from "@/lib/binanceDepositReconcile";

export const runtime = "nodejs";

/**
 * GET ?invoiceId=&coin=&network= → { paid, processing, deposits }
 *
 * Fast path for the checkout modal: checks Binance sub-account deposits for
 * the invoice right now. The matching and settling rules live in
 * reconcileInvoiceDeposit, which the cron_binance_deposit_reconcile cron also
 * runs so invoices get settled even when no browser is polling.
 */
export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const access = await getInvoiceForPayer(req, searchParams.get("invoiceId"));
  if ("error" in access) return access.error;
  const { invoice, userId } = access;

  const coin = (searchParams.get("coin") ?? "USDT").toUpperCase();
  const network = (searchParams.get("network") ?? "TRX").toUpperCase();

  if (!ALLOWED_COINS.includes(coin as (typeof ALLOWED_COINS)[number])) {
    return NextResponse.json(
      { error: `coin must be one of ${ALLOWED_COINS.join(", ")}` },
      { status: 400 },
    );
  }
  if (
    !ALLOWED_NETWORKS.includes(network as (typeof ALLOWED_NETWORKS)[number])
  ) {
    return NextResponse.json(
      { error: `network must be one of ${ALLOWED_NETWORKS.join(", ")}` },
      { status: 400 },
    );
  }
  if (invoice.status === InvoiceStatus.PAID) {
    return NextResponse.json({ paid: true, deposits: [] });
  }
  if (invoice.status === InvoiceStatus.PROCESSING) {
    return NextResponse.json({ paid: false, processing: true, deposits: [] });
  }

  // Same sub-account the checkout showed: the invoice customer's.
  const sub = await getUserBinanceSubaccount(invoice.userId, coin);
  if (!sub) {
    return NextResponse.json(
      { error: "No Binance sub-account for this customer" },
      { status: 409 },
    );
  }

  try {
    const result = await reconcileInvoiceDeposit(
      invoice,
      sub,
      coin,
      network,
      userId,
    );
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof BinanceDepositFetchError) {
      return NextResponse.json(
        { error: "Could not reach Binance" },
        { status: 502 },
      );
    }
    throw error;
  }
}
