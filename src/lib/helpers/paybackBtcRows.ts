import { formatValue } from "@/lib/helpers/formatValue";
import {
  BORROWING_RATE_APR,
  MACHINE_LIFE_YEARS,
  Strategy2Values,
} from "@/lib/helpers/paybackCalculations";
import {
  calculateLifetimeBtcValues,
  calculateMonthlyBtcValues,
  usdToBtc,
} from "@/lib/helpers/paybackBtcCalculations";
import { PaybackStrategyKey } from "@/lib/helpers/paybackStrategyCopy";

export interface PaybackTableRow {
  label: string;
  values: string[];
}

export interface BtcScenarioRowsInput {
  strategy: PaybackStrategyKey;
  os: "STOCK" | "CUSTOM";
  /** BTC/USD of each table column, in column order. */
  prices: number[];
  /** The USD engine's output for each column (Strategy 3 output for S3). */
  usdValues: Strategy2Values[];
  monthlyBillUsd: number;
  /** The capital the USD payback recovers (client: invoiced − bill). */
  machineCostUsd: number;
  /** BTC/USD the machine was bought at. */
  purchaseBtcPrice: number;
  /** Columns with no meaningful payback / profit figure ("--"). */
  dashColumns: number[];
  /** Strategy 0/1A/1B: add the depreciation rows. */
  includeDepreciation: boolean;
}

export const formatBtc = (value: number): string =>
  Number.isFinite(value) ? value.toFixed(8) : "--";

const formatPercent = (value: number): string =>
  `${formatValue(value, "number", { maximumFractionDigits: 0 })}%`;

const formatMultiple = (value: number): string =>
  formatValue(value, "number", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatMonths = (value: number): string =>
  value === Infinity ? "∞" : Math.round(value).toLocaleString("en-US");

/**
 * The scenario table's rows in BTC, for the selected strategy and OS (labels
 * already carry no OS suffix, like the USD rows after filtering). Values
 * come from paybackBtcCalculations, fed the same USD engine output as the
 * USD table, so the two units always describe the same scenario.
 */
export const buildBtcScenarioRows = ({
  strategy,
  os,
  prices,
  usdValues,
  monthlyBillUsd,
  machineCostUsd,
  purchaseBtcPrice,
  dashColumns,
  includeDepreciation,
}: BtcScenarioRowsInput): PaybackTableRow[] => {
  const stock = os === "STOCK";
  const dash = new Set(dashColumns);
  const perColumn = (fn: (index: number) => string) =>
    usdValues.map((_, index) => fn(index));
  const unlessDash = (fn: (index: number) => string) =>
    perColumn((index) => (dash.has(index) ? "--" : fn(index)));

  const machineCostBtc = usdToBtc(machineCostUsd, purchaseBtcPrice);
  const machineCostRow: PaybackTableRow = {
    label: "Machine Cost (BTC)",
    values: perColumn(() => formatBtc(machineCostBtc)),
  };
  const dailyRow: PaybackTableRow = {
    label: "Daily BTC Reward",
    values: perColumn((i) =>
      formatBtc(stock ? usdValues[i].dailyBtcStock : usdValues[i].dailyBtcLux),
    ),
  };

  const monthly = usdValues.map((usd, i) =>
    calculateMonthlyBtcValues(
      usd,
      prices[i],
      monthlyBillUsd,
      machineCostUsd,
      purchaseBtcPrice,
    ),
  );
  const netMonthly = (i: number) =>
    stock ? monthly[i].netRevenueBtcStock : monthly[i].netRevenueBtcLux;
  // Monthly revenue, the bill in BTC, what is left, and the payback months —
  // the same monthly block the USD table shows.
  const monthlyRows: PaybackTableRow[] = [
    {
      label: "Monthly Revenue (BTC)",
      values: perColumn((i) =>
        formatBtc(
          stock
            ? monthly[i].monthlyRevenueBtcStock
            : monthly[i].monthlyRevenueBtcLux,
        ),
      ),
    },
    {
      label: "Electricity & Hosting Charges (BTC)",
      values: perColumn((i) => formatBtc(monthly[i].chargesBtc)),
    },
    {
      label: "Net Revenue (BTC)",
      values: perColumn((i) => formatBtc(netMonthly(i))),
    },
    {
      label: "Payback Months (BTC)",
      values: unlessDash((i) =>
        formatMonths(
          stock ? monthly[i].paybackMonthsStock : monthly[i].paybackMonthsLux,
        ),
      ),
    },
  ];

  if (strategy === "STRATEGY_2" || strategy === "STRATEGY_3") {
    const lifetime = usdValues.map((usd, i) =>
      calculateLifetimeBtcValues(
        usd,
        prices[i],
        machineCostUsd,
        purchaseBtcPrice,
      ),
    );
    const lifetimeRow: PaybackTableRow = {
      label: "Lifetime Machine Revenue (BTC)",
      values: perColumn((i) =>
        formatBtc(
          stock ? lifetime[i].lifetimeBtcStock : lifetime[i].lifetimeBtcLux,
        ),
      ),
    };
    const resultRows = (netLabel: string): PaybackTableRow[] => [
      {
        label: netLabel,
        values: unlessDash((i) =>
          formatBtc(
            stock
              ? lifetime[i].netBtcLifetimeStock
              : lifetime[i].netBtcLifetimeLux,
          ),
        ),
      },
      {
        label: "Return Multiple (X) (BTC)",
        values: unlessDash((i) =>
          formatMultiple(
            stock
              ? lifetime[i].returnMultipleStock
              : lifetime[i].returnMultipleLux,
          ),
        ),
      },
      {
        label: "ROI over Lifetime (BTC)",
        values: unlessDash((i) =>
          formatPercent(
            stock ? lifetime[i].roiLifetimeStock : lifetime[i].roiLifetimeLux,
          ),
        ),
      },
      {
        label: "ROI/Year (BTC)",
        values: unlessDash((i) =>
          formatPercent(
            stock ? lifetime[i].roiPerYearStock : lifetime[i].roiPerYearLux,
          ),
        ),
      },
    ];

    // Mirrors the USD Strategy 2 / 3 tables row for row, in BTC. Strategy 3
    // adds the loan: its interest, and the balance (bills + interest) repaid
    // at the end by selling BTC at the column's price.
    const loanRows: PaybackTableRow[] =
      strategy === "STRATEGY_3"
        ? [
            {
              label: `Loan Interest (${BORROWING_RATE_APR.toFixed(2)}% APR) (BTC)`,
              values: perColumn((i) => formatBtc(lifetime[i].loanInterestBtc)),
            },
            {
              label: "Loan Balance at End of Life (BTC)",
              values: perColumn((i) => formatBtc(lifetime[i].loanRepaymentBtc)),
            },
          ]
        : [];

    return [
      dailyRow,
      ...monthlyRows,
      lifetimeRow,
      {
        label: "Machine Depreciation (BTC)",
        values: perColumn(() => formatBtc(machineCostBtc)),
      },
      {
        label: "Lifetime Electricity & Hosting Charges (BTC)",
        values: perColumn((i) => formatBtc(lifetime[i].lifetimeChargesBtc)),
      },
      ...loanRows,
      ...resultRows("Net Profit over Lifetime (BTC)"),
    ];
  }

  // Strategy 0 / 1A / 1B
  const rows: PaybackTableRow[] = [
    machineCostRow,
    dailyRow,
    ...monthlyRows,
    {
      label: "Annual ROI (BTC)",
      values: unlessDash((i) =>
        formatPercent(
          stock ? monthly[i].roiPerYearStock : monthly[i].roiPerYearLux,
        ),
      ),
    },
  ];

  if (includeDepreciation) {
    const monthlyDepreciationBtc = machineCostBtc / (MACHINE_LIFE_YEARS * 12);
    rows.push(
      {
        label: "Monthly Machine Depreciation (BTC)",
        values: perColumn(() => formatBtc(monthlyDepreciationBtc)),
      },
      {
        label: "Monthly Net Profit (BTC)",
        values: perColumn((i) =>
          formatBtc(netMonthly(i) - monthlyDepreciationBtc),
        ),
      },
    );
  }

  return rows;
};
