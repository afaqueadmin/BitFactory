import { prisma } from "@/lib/prisma";
import { fetchBtcDailyClosesUsd } from "@/lib/services/btcDailyCloseService";
import {
  DatedPurchase,
  noPurchaseSummary,
  PurchasePriceSource,
  PurchasePriceSummary,
  summarizePurchasePrice,
} from "@/lib/helpers/paybackPurchasePrice";

/**
 * A client's machine purchases: their paid Hardware Sales invoices, dated
 * by when they were paid (falling back to issue / generation date for
 * older rows without a paid date). Machines = the invoice's HARDWARE line
 * quantities, or its totalMiners when it has no line items.
 */
export const loadClientPurchases = async (
  userId: string,
): Promise<DatedPurchase[]> => {
  const invoices = await prisma.invoice.findMany({
    where: { userId, invoiceType: "HARDWARE_SALES", status: "PAID" },
    select: {
      paidDate: true,
      issuedDate: true,
      invoiceGeneratedDate: true,
      totalMiners: true,
      lineItems: {
        where: { lineItemType: "HARDWARE" },
        select: { quantity: true },
      },
    },
  });

  return invoices.map((invoice) => ({
    date:
      invoice.paidDate ?? invoice.issuedDate ?? invoice.invoiceGeneratedDate,
    machines:
      invoice.lineItems.length > 0
        ? invoice.lineItems.reduce((sum, item) => sum + item.quantity, 0)
        : invoice.totalMiners,
  }));
};

/**
 * The company's machine purchases: hardware procurement history. Negative
 * entries (super-admin stock corrections) are not purchases and are left
 * out by the summary.
 */
export const loadCompanyPurchases = async (): Promise<DatedPurchase[]> => {
  const entries = await prisma.hardwareProcurementHistory.findMany({
    select: { createdAt: true, quantity: true },
  });
  return entries.map((entry) => ({
    date: entry.createdAt,
    machines: entry.quantity,
  }));
};

/** Prices the purchases at each day's BTC close and combines them. */
export const buildPurchasePriceSummary = async (
  source: Exclude<PurchasePriceSource, "NONE">,
  purchases: DatedPurchase[],
): Promise<PurchasePriceSummary> => {
  const usable = purchases.filter((p) => p.machines > 0);
  if (usable.length === 0) return noPurchaseSummary();
  const closes = await fetchBtcDailyClosesUsd(usable.map((p) => p.date));
  return summarizePurchasePrice(source, usable, closes);
};
