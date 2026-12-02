import { describe, it, expect } from "vitest";
import {
  breakevenAtBill,
  hasAnyRate,
  resolveLocationRates,
  resolveRate,
  PaybackRateRow,
} from "@/lib/helpers/paybackLocationRates";

const row = (
  spaceId: string,
  minerModel: string,
  userId: string | null,
  monthlyAmount: number | null,
  machineCost: number | null = null,
): PaybackRateRow => ({
  spaceId,
  minerModel,
  userId,
  monthlyAmount,
  machineCost,
});

const rows: PaybackRateRow[] = [
  row("A", "S21PRO", null, 199, 3000),
  row("A", "S21PRO", "client1", 129),
  row("A", "S21PRO", "client3", null, 2500),
  row("B", "S21XP", "client2", 139),
];

describe("resolveRate", () => {
  it("uses the client's own value over the default", () => {
    expect(resolveRate(rows, "A", "S21PRO", "client1", "monthlyAmount")).toBe(
      129,
    );
  });

  it("falls back to the location default", () => {
    expect(resolveRate(rows, "A", "S21PRO", "client2", "monthlyAmount")).toBe(
      199,
    );
    expect(resolveRate(rows, "A", "S21PRO", null, "machineCost")).toBe(3000);
  });

  it("resolves each field on its own", () => {
    // client1 sets only the bill, so the machine cost is the default's.
    expect(resolveRate(rows, "A", "S21PRO", "client1", "machineCost")).toBe(
      3000,
    );
    // client3 sets only the machine cost, so the bill is the default's.
    expect(resolveRate(rows, "A", "S21PRO", "client3", "machineCost")).toBe(
      2500,
    );
    expect(resolveRate(rows, "A", "S21PRO", "client3", "monthlyAmount")).toBe(
      199,
    );
  });

  it("ignores another client's rows and is null when nothing is set", () => {
    expect(resolveRate(rows, "B", "S21XP", "client1", "monthlyAmount")).toBe(
      null,
    );
    expect(resolveRate(rows, "A", "S21XP", "client1", "monthlyAmount")).toBe(
      null,
    );
  });
});

describe("resolveLocationRates", () => {
  it("lists every space with both models and both fields", () => {
    const spaces = [
      { id: "A", name: "Hall A", location: "Ethiopia" },
      { id: "B", name: "Hall B", location: "Hall B" },
    ];
    const resolved = resolveLocationRates(spaces, rows, "client2");
    expect(resolved).toEqual([
      {
        spaceId: "A",
        label: "Hall A — Ethiopia",
        bill: { S21PRO: 199, S21XP: null },
        machineCost: { S21PRO: 3000, S21XP: null },
      },
      {
        spaceId: "B",
        label: "Hall B",
        bill: { S21PRO: null, S21XP: 139 },
        machineCost: { S21PRO: null, S21XP: null },
      },
    ]);
    expect(resolved.map(hasAnyRate)).toEqual([true, true]);
    expect(resolveLocationRates(spaces, [], null).map(hasAnyRate)).toEqual([
      false,
      false,
    ]);
  });
});

describe("breakevenAtBill", () => {
  it("scales with the bill for the same hashprice", () => {
    const one = breakevenAtBill(50000, 0.00044, 100, 237, 2.5);
    const two = breakevenAtBill(50000, 0.00044, 200, 237, 2.5);
    expect(two).toBeCloseTo(one * 2, 6);
  });

  it("keeps the stored value without a usable hashprice", () => {
    expect(breakevenAtBill(50000, 0, 200, 237, 2.5)).toBe(50000);
    expect(breakevenAtBill(50000, NaN, 200, 237, 2.5)).toBe(50000);
  });
});
