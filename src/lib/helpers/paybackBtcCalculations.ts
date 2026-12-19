/**
 * BTC view of the payback analysis.
 *
 * Purely additive: nothing here changes the USD engine in
 * paybackCalculations.ts. Every function takes that engine's own output
 * (CalculationValues / Strategy2Values / Strategy3Values) and re-expresses it
 * in BTC, so a BTC figure can never disagree with the USD figure beside it.
 *
 * Two prices are in play:
 * - the purchase price: BTC/USD on the day(s) the machines were bought. It
 *   fixes what the machine cost in BTC and is the same in every column.
 * - the scenario price: the table column's BTC/USD. It only decides how much
 *   BTC a USD bill (or loan) costs to settle.
 */
import {
  CalculationValues,
  MACHINE_LIFE_YEARS,
  NEXT_HALVING_DATE,
  Strategy2Values,
  Strategy3Values,
  calculateLifetimeBtc,
} from "@/lib/helpers/paybackCalculations";

const DAYS_PER_MONTH = 365 / 12;

/** USD amount -> BTC at a given BTC/USD price. 0 when the price is unusable. */
export const usdToBtc = (usd: number, btcPriceUsd: number): number =>
  Number.isFinite(btcPriceUsd) && btcPriceUsd > 0 ? usd / btcPriceUsd : 0;

/** One purchase (an invoice, or a procurement batch) for the BTC cost basis. */
export interface BtcPurchase {
  /** BTC/USD close on the purchase date. */
  btcPriceUsd: number;
  /** How much of the total this purchase is: its USD amount, or its machine
   * count when every machine cost the same. */
  weight: number;
}

/**
 * The single BTC/USD price that, applied to the whole USD cost, gives the
 * same BTC as converting each purchase at its own date's price.
 *
 * Total BTC = sum(w / p), total USD = sum(w), so the effective price is
 * sum(w) / sum(w / p) — a weighted harmonic mean. A plain average of the
 * prices would overstate the BTC paid for purchases made when BTC was cheap.
 * Returns null when no purchase is usable.
 */
export const calculateEffectivePurchasePrice = (
  purchases: BtcPurchase[],
): number | null => {
  let totalWeight = 0;
  let totalBtc = 0;
  for (const { btcPriceUsd, weight } of purchases) {
    if (!(btcPriceUsd > 0) || !(weight > 0)) continue;
    if (!Number.isFinite(btcPriceUsd) || !Number.isFinite(weight)) continue;
    totalWeight += weight;
    totalBtc += weight / btcPriceUsd;
  }
  return totalBtc > 0 ? totalWeight / totalBtc : null;
};

export interface MonthlyBtcValues {
  /** What the machine cost, in BTC at the purchase price. */
  machineCostBtc: number;
  dailyBtcStock: number;
  dailyBtcLux: number;
  monthlyRevenueBtcStock: number;
  monthlyRevenueBtcLux: number;
  /** The monthly USD bill, settled in BTC at the scenario price. */
  chargesBtc: number;
  netRevenueBtcStock: number;
  netRevenueBtcLux: number;
  /** Months until net BTC earned equals the BTC spent; Infinity if net <= 0.
   * Ignores the halving, exactly like the USD payback months. */
  paybackMonthsStock: number;
  paybackMonthsLux: number;
  /** Net BTC earned per year as a % of the BTC spent. */
  roiPerYearStock: number;
  roiPerYearLux: number;
}

/**
 * Strategy 0 / 1A / 1B in BTC: monthly revenue, the bill sold off in BTC, and
 * what is left — the same rows as the USD table, one unit over.
 */
export const calculateMonthlyBtcValues = (
  usd: CalculationValues,
  scenarioBtcPrice: number,
  monthlyBillUsd: number,
  machineCostUsd: number,
  purchaseBtcPrice: number,
): MonthlyBtcValues => {
  const machineCostBtc = usdToBtc(machineCostUsd, purchaseBtcPrice);
  const monthlyRevenueBtcStock = usd.dailyBtcStock * DAYS_PER_MONTH;
  const monthlyRevenueBtcLux = usd.dailyBtcLux * DAYS_PER_MONTH;
  const chargesBtc = usdToBtc(monthlyBillUsd, scenarioBtcPrice);
  const netRevenueBtcStock = monthlyRevenueBtcStock - chargesBtc;
  const netRevenueBtcLux = monthlyRevenueBtcLux - chargesBtc;

  const payback = (net: number) => (net > 0 ? machineCostBtc / net : Infinity);
  const roi = (net: number) =>
    machineCostBtc > 0 ? ((net * 12) / machineCostBtc) * 100 : 0;

  return {
    machineCostBtc,
    dailyBtcStock: usd.dailyBtcStock,
    dailyBtcLux: usd.dailyBtcLux,
    monthlyRevenueBtcStock,
    monthlyRevenueBtcLux,
    chargesBtc,
    netRevenueBtcStock,
    netRevenueBtcLux,
    paybackMonthsStock: payback(netRevenueBtcStock),
    paybackMonthsLux: payback(netRevenueBtcLux),
    roiPerYearStock: roi(netRevenueBtcStock),
    roiPerYearLux: roi(netRevenueBtcLux),
  };
};

export interface LifetimeBtcValues {
  machineCostBtc: number;
  lifetimeBtcStock: number;
  lifetimeBtcLux: number;
  /** Lifetime USD bills, as BTC at the scenario price. Strategy 2 deducts
   * them, like its USD net profit does. */
  lifetimeChargesBtc: number;
  /** Strategy 3 only (else 0): the loan's interest, in BTC at the scenario
   * price (it is settled at the end, with the bills). */
  loanInterestBtc: number;
  /** Strategy 3 only (else 0): BTC sold at end of life, at the scenario
   * price, to repay the loan balance (bills + interest). */
  loanRepaymentBtc: number;
  netBtcLifetimeStock: number;
  netBtcLifetimeLux: number;
  /** BTC mined / BTC spent (machine plus bills for Strategy 2; machine plus
   * the loan repayment for Strategy 3). */
  returnMultipleStock: number;
  returnMultipleLux: number;
  /** Net BTC as a % of the BTC capital, on the USD basis for both
   * strategies: machine + half the bills (interest is a cost, not capital). */
  roiLifetimeStock: number;
  roiLifetimeLux: number;
  roiPerYearStock: number;
  roiPerYearLux: number;
}

const isStrategy3 = (
  values: Strategy2Values | Strategy3Values,
): values is Strategy3Values => "loanBalanceAtEnd" in values;

/**
 * Strategy 2 / 3 in BTC over the machine's life (halving included, via the
 * USD engine's lifetime BTC).
 *
 * - Strategy 2: mirrors the USD Strategy 2 rows one unit over — net profit
 *   is mined minus the machine minus the lifetime bills (at the scenario
 *   price), the return multiple is mined over (machine + bills), and ROI
 *   uses the same basis as USD: machine + half the bills.
 * - Strategy 3 (pass calculateStrategy3Values output): mirrors the USD
 *   Strategy 3 rows — the loan balance (bills + interest) is repaid at the
 *   end by selling BTC at the scenario price, so net profit is mined minus
 *   the machine minus that repayment. ROI keeps Strategy 2's basis, as the
 *   USD Strategy 3 does.
 */
export const calculateLifetimeBtcValues = (
  usd: Strategy2Values | Strategy3Values,
  scenarioBtcPrice: number,
  machineCostUsd: number,
  purchaseBtcPrice: number,
  machineLifeYears: number = MACHINE_LIFE_YEARS,
): LifetimeBtcValues => {
  const machineCostBtc = usdToBtc(machineCostUsd, purchaseBtcPrice);
  const lifetimeChargesBtc = usdToBtc(
    usd.lifetimeElectricityHostingCharges,
    scenarioBtcPrice,
  );
  const strategy3 = isStrategy3(usd);
  const loanRepaymentBtc = strategy3
    ? usdToBtc(usd.loanBalanceAtEnd, scenarioBtcPrice)
    : 0;
  const loanInterestBtc = strategy3
    ? usdToBtc(usd.loanInterest, scenarioBtcPrice)
    : 0;

  // BTC that leaves: the machine, plus the bills (Strategy 2) or the loan
  // that paid them, interest included (Strategy 3).
  const btcOut =
    machineCostBtc + (strategy3 ? loanRepaymentBtc : lifetimeChargesBtc);
  const roiBasis = machineCostBtc + lifetimeChargesBtc / 2;
  const net = (mined: number) => mined - btcOut;
  const multiple = (mined: number) => (btcOut > 0 ? mined / btcOut : 0);
  const roi = (mined: number) =>
    roiBasis > 0 ? (net(mined) / roiBasis) * 100 : 0;

  const roiLifetimeStock = roi(usd.lifetimeBtcStock);
  const roiLifetimeLux = roi(usd.lifetimeBtcLux);

  return {
    machineCostBtc,
    lifetimeBtcStock: usd.lifetimeBtcStock,
    lifetimeBtcLux: usd.lifetimeBtcLux,
    lifetimeChargesBtc,
    loanInterestBtc,
    loanRepaymentBtc,
    netBtcLifetimeStock: net(usd.lifetimeBtcStock),
    netBtcLifetimeLux: net(usd.lifetimeBtcLux),
    returnMultipleStock: multiple(usd.lifetimeBtcStock),
    returnMultipleLux: multiple(usd.lifetimeBtcLux),
    roiLifetimeStock,
    roiLifetimeLux,
    roiPerYearStock: roiLifetimeStock / machineLifeYears,
    roiPerYearLux: roiLifetimeLux / machineLifeYears,
  };
};

export interface YearlyBtcRow {
  /** 1-based year of the machine's life. */
  year: number;
  startDate: Date;
  endDate: Date;
  /** BTC mined that year, halved for days on/after the halving. */
  minedBtc: number;
  /** That year's bills (12 months) in BTC at the scenario price. */
  chargesBtc: number;
  /** minedBtc - chargesBtc; negative when the bill outruns the mining. */
  netBtc: number;
}

/**
 * Year-by-year BTC for one machine, so the halving's effect is visible.
 *
 * Year k's mining is lifetime(k years) - lifetime(k-1 years) from the same
 * calculateLifetimeBtc the USD engine uses, so the years always sum to the
 * table's lifetime BTC.
 */
export const calculateYearlyBtcBreakdown = (
  dailyBtc: number,
  scenarioBtcPrice: number,
  monthlyBillUsd: number,
  startDate: Date = new Date(),
  machineLifeYears: number = MACHINE_LIFE_YEARS,
  halvingDate: Date = NEXT_HALVING_DATE,
): YearlyBtcRow[] => {
  const chargesBtc = usdToBtc(monthlyBillUsd * 12, scenarioBtcPrice);
  const rows: YearlyBtcRow[] = [];
  let minedBefore = 0;

  for (let year = 1; year <= machineLifeYears; year++) {
    const minedThrough = calculateLifetimeBtc(
      dailyBtc,
      startDate,
      year,
      halvingDate,
    );
    const minedBtc = minedThrough - minedBefore;
    minedBefore = minedThrough;

    const yearStart = new Date(startDate);
    yearStart.setFullYear(yearStart.getFullYear() + year - 1);
    const yearEnd = new Date(startDate);
    yearEnd.setFullYear(yearEnd.getFullYear() + year);

    rows.push({
      year,
      startDate: yearStart,
      endDate: yearEnd,
      minedBtc,
      chargesBtc,
      netBtc: minedBtc - chargesBtc,
    });
  }

  return rows;
};
