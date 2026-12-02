import { MinerModel } from "@/lib/helpers/paybackCalculations";

export const PAYBACK_RATE_MODELS: MinerModel[] = ["S21PRO", "S21XP"];

export const isMinerModel = (value: unknown): value is MinerModel =>
  value === "S21PRO" || value === "S21XP";

export interface PaybackRateSpace {
  id: string;
  name: string;
  location: string;
}

export interface PaybackRateRow {
  spaceId: string;
  minerModel: string;
  userId: string | null;
  monthlyAmount: number;
}

/** One location as the client payback page sees it; null = no rate set,
 * so the page uses the global Monthly Invoicing Amount. */
export interface ResolvedLocationRate {
  spaceId: string;
  label: string;
  S21PRO: number | null;
  S21XP: number | null;
}

export const spaceLabel = (space: PaybackRateSpace): string =>
  space.location && space.location !== space.name
    ? `${space.name} — ${space.location}`
    : space.name;

/** The monthly bill for one client: their own rate, else the location's
 * default (userId null). Other clients' rates are ignored. */
export const resolveRate = (
  rows: PaybackRateRow[],
  spaceId: string,
  miner: MinerModel,
  userId: string | null,
): number | null => {
  const match = (owner: string | null) =>
    rows.find(
      (r) =>
        r.spaceId === spaceId && r.minerModel === miner && r.userId === owner,
    );
  const row = (userId ? match(userId) : undefined) ?? match(null);
  return row ? Number(row.monthlyAmount) : null;
};

/** Every location with the rates that apply to `userId` (null = defaults). */
export const resolveLocationRates = (
  spaces: PaybackRateSpace[],
  rows: PaybackRateRow[],
  userId: string | null,
): ResolvedLocationRate[] =>
  spaces.map((space) => ({
    spaceId: space.id,
    label: spaceLabel(space),
    S21PRO: resolveRate(rows, space.id, "S21PRO", userId),
    S21XP: resolveRate(rows, space.id, "S21XP", userId),
  }));
