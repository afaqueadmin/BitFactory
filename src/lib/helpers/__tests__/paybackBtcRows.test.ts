import { describe, it, expect } from "vitest";
import {
  calculateStrategy2Values,
  calculateStrategy3Values,
} from "@/lib/helpers/paybackCalculations";
import { buildBtcScenarioRows } from "@/lib/helpers/paybackBtcRows";

const PRICES = [90_000, 100_000, 200_000, 60_000];
const BILL = 199.05;
const CAPITAL = 4050.95;

const usdFor = (strategy3: boolean) =>
  PRICES.map((price) =>
    (strategy3 ? calculateStrategy3Values : calculateStrategy2Values)(
      price,
      0.00044827,
      236,
      252,
      2.5,
      2.5,
      BILL,
      CAPITAL,
    ),
  );

const labels = (rows: { label: string }[]) => rows.map((r) => r.label);

describe("buildBtcScenarioRows", () => {
  it("Strategy 1B: monthly BTC rows, one value per column", () => {
    const rows = buildBtcScenarioRows({
      strategy: "STRATEGY_1B",
      os: "STOCK",
      prices: PRICES,
      usdValues: usdFor(false),
      monthlyBillUsd: BILL,
      machineCostUsd: CAPITAL,
      purchaseBtcPrice: 115_000,
      dashColumns: [3],
      includeDepreciation: false,
    });

    expect(labels(rows)).toEqual([
      "Machine Cost (BTC)",
      "Daily BTC Reward",
      "Monthly Revenue (BTC)",
      "Electricity & Hosting Charges (BTC)",
      "Net Revenue (BTC)",
      "Payback Months (BTC)",
      "Annual ROI (BTC)",
    ]);
    for (const row of rows) expect(row.values).toHaveLength(PRICES.length);

    const machine = rows[0].values;
    expect(new Set(machine).size).toBe(1);
    expect(machine[0]).toBe((CAPITAL / 115_000).toFixed(8));

    const charges = rows[3].values;
    expect(charges[1]).toBe((BILL / 100_000).toFixed(8));

    const payback = rows[5].values;
    expect(payback[3]).toBe("--");
  });

  it("adds depreciation rows when asked", () => {
    const rows = buildBtcScenarioRows({
      strategy: "STRATEGY_0",
      os: "CUSTOM",
      prices: PRICES,
      usdValues: usdFor(false),
      monthlyBillUsd: BILL,
      machineCostUsd: CAPITAL,
      purchaseBtcPrice: 115_000,
      dashColumns: [],
      includeDepreciation: true,
    });
    expect(labels(rows)).toContain("Monthly Machine Depreciation (BTC)");
    expect(labels(rows)).toContain("Monthly Net Profit (BTC)");
  });

  it("Strategy 2: mirrors the USD Strategy 2 rows, in BTC", () => {
    const rows = buildBtcScenarioRows({
      strategy: "STRATEGY_2",
      os: "STOCK",
      prices: PRICES,
      usdValues: usdFor(false),
      monthlyBillUsd: BILL,
      machineCostUsd: CAPITAL,
      purchaseBtcPrice: 115_000,
      dashColumns: [3],
      includeDepreciation: false,
    });
    expect(labels(rows)).toEqual([
      "Daily BTC Reward",
      "Monthly Revenue (BTC)",
      "Electricity & Hosting Charges (BTC)",
      "Net Revenue (BTC)",
      "Payback Months (BTC)",
      "Lifetime Machine Revenue (BTC)",
      "Machine Depreciation (BTC)",
      "Lifetime Electricity & Hosting Charges (BTC)",
      "Net Profit over Lifetime (BTC)",
      "Return Multiple (X) (BTC)",
      "ROI over Lifetime (BTC)",
      "ROI/Year (BTC)",
    ]);
    const net = rows.find(
      (r) => r.label === "Net Profit over Lifetime (BTC)",
    )!.values;
    expect(Number(net[2])).toBeGreaterThan(Number(net[1]));
    expect(net[3]).toBe("--");
  });

  it("Strategy 3: BTC sold to repay the loan shrinks as the price rises", () => {
    const rows = buildBtcScenarioRows({
      strategy: "STRATEGY_3",
      os: "STOCK",
      prices: PRICES,
      usdValues: usdFor(true),
      monthlyBillUsd: BILL,
      machineCostUsd: CAPITAL,
      purchaseBtcPrice: 115_000,
      dashColumns: [],
      includeDepreciation: false,
    });
    expect(labels(rows)).toEqual([
      "Daily BTC Reward",
      "Monthly Revenue (BTC)",
      "Electricity & Hosting Charges (BTC)",
      "Net Revenue (BTC)",
      "Payback Months (BTC)",
      "Lifetime Machine Revenue (BTC)",
      "Machine Depreciation (BTC)",
      "Lifetime Electricity & Hosting Charges (BTC)",
      "Loan Interest (4.00% APR) (BTC)",
      "Loan Balance at End of Life (BTC)",
      "Net Profit over Lifetime (BTC)",
      "Return Multiple (X) (BTC)",
      "ROI over Lifetime (BTC)",
      "ROI/Year (BTC)",
    ]);
    const repay = rows
      .find((r) => r.label === "Loan Balance at End of Life (BTC)")!
      .values.map(Number);
    expect(repay[2]).toBeLessThan(repay[1]);
    expect(repay[1]).toBeCloseTo(repay[2] * 2, 6);
  });
});
