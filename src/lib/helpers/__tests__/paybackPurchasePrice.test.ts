import { describe, it, expect } from "vitest";
import {
  resolvePurchasePrice,
  summarizePurchasePrice,
} from "@/lib/helpers/paybackPurchasePrice";

const day = (iso: string) => new Date(`${iso}T10:30:00Z`);

describe("summarizePurchasePrice", () => {
  it("combines purchases at each day's close, weighted by machines", () => {
    const closes = new Map([
      ["2025-03-10", 85_000],
      ["2025-09-02", 112_000],
    ]);
    const summary = summarizePurchasePrice(
      "PROCUREMENT",
      [
        { date: day("2025-09-02"), machines: 50 },
        { date: day("2025-03-10"), machines: 100 },
      ],
      closes,
    );

    const expectedBtcPerUsd = (100 / 85_000 + 50 / 112_000) / 150;
    expect(summary.source).toBe("PROCUREMENT");
    expect(summary.effectivePrice).toBeCloseTo(1 / expectedBtcPerUsd, 6);
    expect(summary.machineCount).toBe(150);
    expect(summary.purchaseCount).toBe(2);
    expect(summary.firstDate).toBe("2025-03-10");
    expect(summary.lastDate).toBe("2025-09-02");
  });

  it("leaves out stock corrections and days with no close", () => {
    const summary = summarizePurchasePrice(
      "PROCUREMENT",
      [
        { date: day("2025-03-10"), machines: 10 },
        { date: day("2025-04-01"), machines: -4 },
        { date: day("2025-05-01"), machines: 6 },
      ],
      new Map([
        ["2025-03-10", 80_000],
        ["2025-04-01", 82_000],
      ]),
    );
    expect(summary.effectivePrice).toBeCloseTo(80_000, 6);
    expect(summary.machineCount).toBe(10);
  });

  it("is source NONE when nothing is usable", () => {
    const summary = summarizePurchasePrice(
      "INVOICES",
      [{ date: day("2025-03-10"), machines: 3 }],
      new Map(),
    );
    expect(summary.source).toBe("NONE");
    expect(summary.effectivePrice).toBeNull();
  });
});

describe("resolvePurchasePrice", () => {
  it("falls back to today's price with no purchase", () => {
    expect(resolvePurchasePrice(null, 90_000)).toEqual({
      price: 90_000,
      detail: "Today's price (no purchase found)",
    });
  });

  it("describes a single purchase", () => {
    const resolved = resolvePurchasePrice(
      {
        source: "INVOICES",
        effectivePrice: 115_000,
        machineCount: 1,
        purchaseCount: 1,
        firstDate: "2025-08-12",
        lastDate: "2025-08-12",
      },
      90_000,
    );
    expect(resolved.price).toBe(115_000);
    expect(resolved.detail).toBe("Aug 12, 2025 (1 machine)");
  });

  it("describes several purchases as a range", () => {
    const resolved = resolvePurchasePrice(
      {
        source: "INVOICES",
        effectivePrice: 100_000,
        machineCount: 15,
        purchaseCount: 2,
        firstDate: "2025-08-12",
        lastDate: "2025-11-03",
      },
      90_000,
    );
    expect(resolved.detail).toBe(
      "Aug 12, 2025 – Nov 3, 2025 (avg. of 15 machines, 2 purchases)",
    );
  });
});
