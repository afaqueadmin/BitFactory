import { describe, it, expect } from "vitest";
import {
  calculateAllValues,
  calculateLifetimeBtc,
  calculateStrategy2Values,
  calculateStrategy3Values,
  NEXT_HALVING_DATE,
} from "@/lib/helpers/paybackCalculations";
import {
  calculateEffectivePurchasePrice,
  calculateLifetimeBtcValues,
  calculateMonthlyBtcValues,
  calculateYearlyBtcBreakdown,
  usdToBtc,
} from "@/lib/helpers/paybackBtcCalculations";

// S21 Pro defaults from paybackConfigHelpers.
const REWARD = 0.00044827;
const HASH_STOCK = 236;
const HASH_LUX = 252;
const COMMISSION = 2.5;
const BILL = 199.05;
const CAPITAL = 4050.95;
const START = new Date(Date.UTC(2026, 11, 19));

const monthlyUsd = (price: number) =>
  calculateAllValues(
    price,
    REWARD,
    HASH_STOCK,
    HASH_LUX,
    COMMISSION,
    COMMISSION,
    BILL,
    CAPITAL,
  );

const strategy2Usd = (price: number) =>
  calculateStrategy2Values(
    price,
    REWARD,
    HASH_STOCK,
    HASH_LUX,
    COMMISSION,
    COMMISSION,
    BILL,
    CAPITAL,
    5,
    START,
  );

const strategy3Usd = (price: number) =>
  calculateStrategy3Values(
    price,
    REWARD,
    HASH_STOCK,
    HASH_LUX,
    COMMISSION,
    COMMISSION,
    BILL,
    CAPITAL,
    5,
    START,
  );

describe("usdToBtc", () => {
  it("divides by the price", () => {
    expect(usdToBtc(5000, 100_000)).toBeCloseTo(0.05, 10);
  });

  it("returns 0 for an unusable price", () => {
    expect(usdToBtc(5000, 0)).toBe(0);
    expect(usdToBtc(5000, NaN)).toBe(0);
  });
});

describe("calculateEffectivePurchasePrice", () => {
  it("returns the price itself for a single purchase", () => {
    expect(
      calculateEffectivePurchasePrice([{ btcPriceUsd: 115_000, weight: 10 }]),
    ).toBeCloseTo(115_000, 6);
  });

  it("gives the price that reproduces the summed BTC of every purchase", () => {
    const purchases = [
      { btcPriceUsd: 85_000, weight: 100 * CAPITAL },
      { btcPriceUsd: 112_000, weight: 50 * CAPITAL },
    ];
    const totalBtc = (100 * CAPITAL) / 85_000 + (50 * CAPITAL) / 112_000;
    const price = calculateEffectivePurchasePrice(purchases)!;

    expect((150 * CAPITAL) / price).toBeCloseTo(totalBtc, 10);
    // Harmonic, so below the plain weighted average (94,000).
    expect(price).toBeLessThan(94_000);
  });

  it("skips unusable purchases and returns null when none are left", () => {
    expect(
      calculateEffectivePurchasePrice([
        { btcPriceUsd: 0, weight: 5 },
        { btcPriceUsd: 90_000, weight: 0 },
      ]),
    ).toBeNull();
    expect(calculateEffectivePurchasePrice([])).toBeNull();
  });
});

describe("calculateMonthlyBtcValues", () => {
  it("re-expresses the USD rows in BTC: net BTC x scenario price = net USD", () => {
    const price = 100_000;
    const usd = monthlyUsd(price);
    const btc = calculateMonthlyBtcValues(usd, price, BILL, CAPITAL, 115_000);

    expect(btc.dailyBtcStock).toBe(usd.dailyBtcStock);
    expect(btc.monthlyRevenueBtcStock * price).toBeCloseTo(
      usd.monthlyRevenueStock,
      6,
    );
    expect(btc.chargesBtc).toBeCloseTo(BILL / price, 12);
    expect(btc.netRevenueBtcStock * price).toBeCloseTo(usd.netRevenueStock, 6);
    expect(btc.netRevenueBtcLux * price).toBeCloseTo(usd.netRevenueLux, 6);
  });

  it("matches the USD payback months when bought at the scenario price", () => {
    const price = 150_000;
    const usd = monthlyUsd(price);
    const btc = calculateMonthlyBtcValues(usd, price, BILL, CAPITAL, price);

    expect(btc.paybackMonthsStock).toBeCloseTo(usd.paybackMonthsStock, 8);
    expect(btc.paybackMonthsLux).toBeCloseTo(usd.paybackMonthsLux, 8);
  });

  it("prices the machine at the purchase price, not the scenario price", () => {
    const btc = calculateMonthlyBtcValues(
      monthlyUsd(500_000),
      500_000,
      BILL,
      CAPITAL,
      115_000,
    );
    expect(btc.machineCostBtc).toBeCloseTo(CAPITAL / 115_000, 12);
    expect(btc.paybackMonthsStock).toBeCloseTo(
      btc.machineCostBtc / btc.netRevenueBtcStock,
      10,
    );
    expect(btc.roiPerYearStock).toBeCloseTo(
      ((btc.netRevenueBtcStock * 12) / btc.machineCostBtc) * 100,
      8,
    );
  });

  it("returns Infinity payback when the bill outruns the mining", () => {
    const price = 50_000;
    const btc = calculateMonthlyBtcValues(
      monthlyUsd(price),
      price,
      BILL,
      CAPITAL,
      115_000,
    );
    expect(btc.netRevenueBtcStock).toBeLessThan(0);
    expect(btc.paybackMonthsStock).toBe(Infinity);
  });
});

describe("calculateLifetimeBtcValues", () => {
  it("Strategy 2: net profit is mined minus machine minus bills, like USD", () => {
    const price = 200_000;
    const usd = strategy2Usd(price);
    const btc = calculateLifetimeBtcValues(usd, price, CAPITAL, 115_000);
    const machineBtc = CAPITAL / 115_000;
    const billsBtc = (BILL * 60) / price;

    expect(btc.loanRepaymentBtc).toBe(0);
    expect(btc.lifetimeChargesBtc).toBeCloseTo(billsBtc, 12);
    expect(btc.netBtcLifetimeStock).toBeCloseTo(
      usd.lifetimeBtcStock - machineBtc - billsBtc,
      12,
    );
    expect(btc.returnMultipleStock).toBeCloseTo(
      usd.lifetimeBtcStock / (machineBtc + billsBtc),
      8,
    );
    // Same ROI basis as USD Strategy 2: machine + half the bills.
    expect(btc.roiLifetimeStock).toBeCloseTo(
      (btc.netBtcLifetimeStock / (machineBtc + billsBtc / 2)) * 100,
      8,
    );
  });

  it("Strategy 2: matches the USD figures when bought at the scenario price", () => {
    const price = 150_000;
    const usd = strategy2Usd(price);
    const btc = calculateLifetimeBtcValues(usd, price, CAPITAL, price);

    expect(btc.netBtcLifetimeStock * price).toBeCloseTo(
      usd.netProfitLifetimeStock,
      4,
    );
    expect(btc.returnMultipleStock).toBeCloseTo(usd.returnMultipleStock, 8);
    expect(btc.roiLifetimeStock).toBeCloseTo(usd.roiLifetimeStock, 8);
  });

  it("Strategy 2: a higher scenario price means fewer BTC for bills, more net", () => {
    const low = calculateLifetimeBtcValues(
      strategy2Usd(100_000),
      100_000,
      CAPITAL,
      115_000,
    );
    const high = calculateLifetimeBtcValues(
      strategy2Usd(500_000),
      500_000,
      CAPITAL,
      115_000,
    );
    expect(high.netBtcLifetimeStock).toBeGreaterThan(low.netBtcLifetimeStock);
  });

  it("Strategy 3: sells BTC at the scenario price to repay bills + interest", () => {
    const price = 200_000;
    const usd = strategy3Usd(price);
    const btc = calculateLifetimeBtcValues(usd, price, CAPITAL, 115_000);
    const machineBtc = CAPITAL / 115_000;

    expect(btc.loanRepaymentBtc).toBeCloseTo(usd.loanBalanceAtEnd / price, 12);
    expect(btc.netBtcLifetimeStock).toBeCloseTo(
      usd.lifetimeBtcStock - machineBtc - btc.loanRepaymentBtc,
      12,
    );
    expect(btc.returnMultipleStock).toBeCloseTo(
      usd.lifetimeBtcStock / (machineBtc + btc.loanRepaymentBtc),
      8,
    );
  });

  it("Strategy 3: matches the USD figures when bought at the scenario price", () => {
    const price = 150_000;
    const usd = strategy3Usd(price);
    const btc = calculateLifetimeBtcValues(usd, price, CAPITAL, price);

    expect(btc.loanInterestBtc * price).toBeCloseTo(usd.loanInterest, 6);
    expect(btc.loanRepaymentBtc * price).toBeCloseTo(usd.loanBalanceAtEnd, 6);
    expect(btc.netBtcLifetimeStock * price).toBeCloseTo(
      usd.netProfitLifetimeStock,
      4,
    );
    expect(btc.returnMultipleStock).toBeCloseTo(usd.returnMultipleStock, 8);
    expect(btc.roiLifetimeStock).toBeCloseTo(usd.roiLifetimeStock, 8);
  });

  it("Strategy 3: goes negative when the loan costs more BTC than is mined", () => {
    const price = 60_000;
    const btc = calculateLifetimeBtcValues(
      strategy3Usd(price),
      price,
      CAPITAL,
      115_000,
    );
    expect(btc.netBtcLifetimeStock).toBeLessThan(0);
  });
});

describe("calculateYearlyBtcBreakdown", () => {
  it("years sum to the lifetime BTC", () => {
    const dailyBtc = 0.000103;
    const rows = calculateYearlyBtcBreakdown(dailyBtc, 100_000, BILL, START);
    const total = rows.reduce((sum, r) => sum + r.minedBtc, 0);

    expect(rows).toHaveLength(5);
    expect(total).toBeCloseTo(calculateLifetimeBtc(dailyBtc, START), 12);
  });

  it("halves mining after the halving and charges a year of bills in BTC", () => {
    const dailyBtc = 0.000103;
    const rows = calculateYearlyBtcBreakdown(dailyBtc, 100_000, BILL, START);

    // Year 1 (Dec 2026 - Dec 2027) is fully before the April 2028 halving.
    expect(rows[0].endDate.getTime()).toBeLessThan(NEXT_HALVING_DATE.getTime());
    // Year 3 onward is fully after it, at half the year-1 rate.
    expect(rows[2].minedBtc).toBeLessThan(rows[0].minedBtc * 0.55);
    expect(rows[1].minedBtc).toBeLessThan(rows[0].minedBtc);
    expect(rows[1].minedBtc).toBeGreaterThan(rows[2].minedBtc);

    for (const row of rows) {
      expect(row.chargesBtc).toBeCloseTo((BILL * 12) / 100_000, 12);
      expect(row.netBtc).toBeCloseTo(row.minedBtc - row.chargesBtc, 12);
    }
  });
});
