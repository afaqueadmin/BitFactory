/** Splits a hashrate (H/s) into a number and a small unit. */
export function hashrateParts(hs: number): { value: string; unit: string } {
  const th = (hs || 0) / 1e12;
  return th >= 1000
    ? { value: (th / 1000).toFixed(2), unit: "PH/s" }
    : { value: th.toFixed(2), unit: "TH/s" };
}

export function formatKw(kw: number): string {
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: kw >= 100 ? 0 : 2,
  }).format(kw);
}

export type Runway =
  { kind: "days"; days: number } | { kind: "no-cost" } | { kind: "empty" };

/** Whole days of hosting the balance covers at the current daily cost. */
export function hostingRunway(balance: number, dailyCost: number): Runway {
  if (!(dailyCost > 0)) return { kind: "no-cost" };
  if (balance <= 0) return { kind: "empty" };
  return { kind: "days", days: Math.floor(balance / dailyCost) };
}
