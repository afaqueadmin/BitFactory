import { describe, it, expect } from "vitest";
import {
  resolveLocationRates,
  resolveRate,
  PaybackRateRow,
} from "@/lib/helpers/paybackLocationRates";

const rows: PaybackRateRow[] = [
  { spaceId: "A", minerModel: "S21PRO", userId: null, monthlyAmount: 199 },
  { spaceId: "A", minerModel: "S21PRO", userId: "client1", monthlyAmount: 129 },
  { spaceId: "B", minerModel: "S21XP", userId: "client2", monthlyAmount: 139 },
];

describe("resolveRate", () => {
  it("uses the client's own rate over the default", () => {
    expect(resolveRate(rows, "A", "S21PRO", "client1")).toBe(129);
  });

  it("falls back to the location default", () => {
    expect(resolveRate(rows, "A", "S21PRO", "client2")).toBe(199);
    expect(resolveRate(rows, "A", "S21PRO", null)).toBe(199);
  });

  it("ignores another client's rate", () => {
    expect(resolveRate(rows, "B", "S21XP", "client1")).toBeNull();
    expect(resolveRate(rows, "B", "S21XP", null)).toBeNull();
  });

  it("is null when nothing is set", () => {
    expect(resolveRate(rows, "A", "S21XP", "client1")).toBeNull();
  });
});

describe("resolveLocationRates", () => {
  it("lists every space with both models resolved", () => {
    const spaces = [
      { id: "A", name: "Hall A", location: "Ethiopia" },
      { id: "B", name: "Hall B", location: "Hall B" },
    ];
    expect(resolveLocationRates(spaces, rows, "client2")).toEqual([
      { spaceId: "A", label: "Hall A — Ethiopia", S21PRO: 199, S21XP: null },
      { spaceId: "B", label: "Hall B", S21PRO: null, S21XP: 139 },
    ]);
  });
});
