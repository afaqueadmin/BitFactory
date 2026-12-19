import { calculateEffectivePurchasePrice } from "@/lib/helpers/paybackBtcCalculations";

/**
 * Where a payback page's "bought at" BTC price comes from:
 * - INVOICES: the client's paid Hardware Sales invoices
 * - PROCUREMENT: the company's hardware procurement history (company page
 *   and self-mining accounts)
 * - SIMULATION: a simulated account's start date
 * - NONE: no purchase found; the page prices the machine at today's price
 */
export type PurchasePriceSource =
  "INVOICES" | "PROCUREMENT" | "SIMULATION" | "NONE";

/** One purchase on one day: an invoice, or a procurement batch. */
export interface DatedPurchase {
  date: Date;
  machines: number;
}

export interface PurchasePriceSummary {
  source: PurchasePriceSource;
  /** One BTC/USD price for every machine; null when source is NONE. */
  effectivePrice: number | null;
  /** Machines counted, and in how many purchases. */
  machineCount: number;
  purchaseCount: number;
  /** "YYYY-MM-DD" of the earliest / latest counted purchase. */
  firstDate: string | null;
  lastDate: string | null;
}

export const dateKey = (date: Date): string => date.toISOString().slice(0, 10);

export const noPurchaseSummary = (): PurchasePriceSummary => ({
  source: "NONE",
  effectivePrice: null,
  machineCount: 0,
  purchaseCount: 0,
  firstDate: null,
  lastDate: null,
});

const formatDay = (key: string): string =>
  new Date(`${key}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/**
 * The price the BTC view uses and the summary card's wording for it. With
 * no usable purchase (or while it loads) this is today's live price.
 */
export const resolvePurchasePrice = (
  summary: PurchasePriceSummary | null,
  livePrice: number,
): { price: number; detail: string } => {
  if (!summary || summary.effectivePrice === null || !summary.firstDate) {
    return { price: livePrice, detail: "Today's price (no purchase found)" };
  }
  const { firstDate, lastDate, purchaseCount, machineCount } = summary;
  const when =
    firstDate === lastDate || !lastDate
      ? formatDay(firstDate)
      : `${formatDay(firstDate)} – ${formatDay(lastDate)}`;
  const what =
    summary.source === "SIMULATION"
      ? "simulation start"
      : purchaseCount > 1
        ? `avg. of ${machineCount} machines, ${purchaseCount} purchases`
        : `${machineCount} machine${machineCount === 1 ? "" : "s"}`;
  return { price: summary.effectivePrice, detail: `${when} (${what})` };
};

/**
 * Combines every purchase into one per-machine BTC price (each converted at
 * its own day's close, weighted by machines). Purchases with no machines or
 * no close for their day are left out; when none are left the result is
 * source NONE.
 */
export const summarizePurchasePrice = (
  source: Exclude<PurchasePriceSource, "NONE">,
  purchases: DatedPurchase[],
  closes: Map<string, number>,
): PurchasePriceSummary => {
  const counted = purchases
    .filter((p) => p.machines > 0 && closes.has(dateKey(p.date)))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const effectivePrice = calculateEffectivePurchasePrice(
    counted.map((p) => ({
      btcPriceUsd: closes.get(dateKey(p.date))!,
      weight: p.machines,
    })),
  );
  if (effectivePrice === null) return noPurchaseSummary();

  return {
    source,
    effectivePrice,
    machineCount: counted.reduce((sum, p) => sum + p.machines, 0),
    purchaseCount: counted.length,
    firstDate: dateKey(counted[0].date),
    lastDate: dateKey(counted[counted.length - 1].date),
  };
};
