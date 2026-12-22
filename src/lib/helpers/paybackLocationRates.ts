import {
  calculateBreakevenBtcPrice,
  MinerModel,
} from "@/lib/helpers/paybackCalculations";

export const PAYBACK_RATE_MODELS: MinerModel[] = ["S21PRO", "S21XP"];

export const isMinerModel = (value: unknown): value is MinerModel =>
  value === "S21PRO" || value === "S21XP";

export type PaybackRateProfile = "CLIENT" | "COMPANY";

export const isRateProfile = (value: unknown): value is PaybackRateProfile =>
  value === "CLIENT" || value === "COMPANY";

/** The two values a location row can carry. */
export type PaybackRateField = "monthlyAmount" | "machineCost";

export interface PaybackRateSpace {
  id: string;
  name: string;
  location: string;
}

export interface PaybackRateRow {
  spaceId: string;
  minerModel: string;
  userId: string | null;
  monthlyAmount: number | null;
  machineCost: number | null;
}

/** One location as a payback page sees it. null = not set there, so the
 * page uses its standard value (CLIENT machine cost: invoiced − bill). */
export interface ResolvedLocationRate {
  spaceId: string;
  label: string;
  bill: Record<MinerModel, number | null>;
  machineCost: Record<MinerModel, number | null>;
}

export const spaceLabel = (space: PaybackRateSpace): string =>
  space.location && space.location !== space.name
    ? `${space.name} — ${space.location}`
    : space.name;

/** One value for one client, field by field: their own row if it sets that
 * field, else the location's default (userId null). Other clients' rows are
 * ignored. Rows must already be filtered to one profile. */
export const resolveRate = (
  rows: PaybackRateRow[],
  spaceId: string,
  miner: MinerModel,
  userId: string | null,
  field: PaybackRateField,
): number | null => {
  const valueFor = (owner: string | null) =>
    rows.find(
      (r) =>
        r.spaceId === spaceId && r.minerModel === miner && r.userId === owner,
    )?.[field] ?? null;
  const own = userId ? valueFor(userId) : null;
  const value = own ?? valueFor(null);
  return value === null ? null : Number(value);
};

/** Every location with the values that apply to `userId` (null = defaults). */
export const resolveLocationRates = (
  spaces: PaybackRateSpace[],
  rows: PaybackRateRow[],
  userId: string | null,
): ResolvedLocationRate[] =>
  spaces.map((space) => {
    const per = (field: PaybackRateField) =>
      Object.fromEntries(
        PAYBACK_RATE_MODELS.map((m) => [
          m,
          resolveRate(rows, space.id, m, userId, field),
        ]),
      ) as Record<MinerModel, number | null>;
    return {
      spaceId: space.id,
      // Clients and the self-mining account pick by country, not by which
      // Space (company name) backs it - spaceLabel() stays for the admin
      // rate-editing table, which does need to tell spaces apart.
      label: space.location,
      bill: per("monthlyAmount"),
      machineCost: per("machineCost"),
    };
  });

export const hasAnyRate = (loc: ResolvedLocationRate): boolean =>
  PAYBACK_RATE_MODELS.some(
    (m) => loc.bill[m] !== null || loc.machineCost[m] !== null,
  );

/** Breakeven at a different monthly bill for one stored day; the stored
 * value stays when that day has no usable hashprice. */
export const breakevenAtBill = (
  stored: number,
  hashprice: number,
  bill: number,
  hashrateTh: number,
  poolCommission: number,
): number =>
  hashprice > 0
    ? calculateBreakevenBtcPrice(
        bill,
        hashprice,
        hashrateTh,
        poolCommission,
        stored,
      )
    : stored;
