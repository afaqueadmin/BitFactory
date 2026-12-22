import { prisma } from "@/lib/prisma";
import { MinerModel } from "@/lib/helpers/paybackCalculations";
import {
  breakevenAtBill,
  hasAnyRate,
  PaybackRateProfile,
  PaybackRateRow,
  resolveLocationRates,
  resolveRate,
  ResolvedLocationRate,
} from "@/lib/helpers/paybackLocationRates";

/** Rate rows for one profile: the defaults plus, for CLIENT, one client's. */
const loadRows = async (
  profile: PaybackRateProfile,
  userId: string | null,
  where: { spaceId?: string; minerModel?: string } = {},
): Promise<PaybackRateRow[]> => {
  const rows = await prisma.paybackLocationRate.findMany({
    where: {
      ...where,
      profileType: profile,
      OR: [
        { userId: null },
        ...(profile === "CLIENT" && userId ? [{ userId }] : []),
      ],
    },
    select: {
      spaceId: true,
      minerModel: true,
      userId: true,
      monthlyAmount: true,
      machineCost: true,
      hostingRate: true,
    },
  });
  return rows.map((r) => ({
    ...r,
    monthlyAmount: r.monthlyAmount === null ? null : Number(r.monthlyAmount),
    machineCost: r.machineCost === null ? null : Number(r.machineCost),
    hostingRate: r.hostingRate === null ? null : Number(r.hostingRate),
  }));
};

/** Locations with any value set, for a payback page's Location picker.
 * COMPANY ignores userId (one shared set of rates). */
export const loadLocationRates = async (
  profile: PaybackRateProfile,
  userId: string | null,
): Promise<ResolvedLocationRate[]> => {
  const [spaces, rows] = await Promise.all([
    prisma.space.findMany({
      select: { id: true, name: true, location: true },
      orderBy: { createdAt: "asc" },
    }),
    loadRows(profile, userId),
  ]);
  return resolveLocationRates(
    spaces,
    rows,
    profile === "CLIENT" ? userId : null,
  ).filter(hasAnyRate);
};

type BreakevenAdjuster = (
  stored: number,
  hashprice: number,
  os: "STOCK" | "CUSTOM",
) => number;

/** For the Buy vs Mine history: recomputes a day's stored breakeven at the
 * location's monthly bill. Returns stored values unchanged when there is no
 * location or no bill set there. */
export const locationBreakevenAdjuster = async (
  profile: PaybackRateProfile,
  spaceId: string | null,
  miner: MinerModel,
  userId: string | null,
): Promise<BreakevenAdjuster> => {
  const unchanged: BreakevenAdjuster = (stored) => stored;
  if (!spaceId) return unchanged;

  const owner = profile === "CLIENT" ? userId : null;
  const bill = resolveRate(
    await loadRows(profile, owner, { spaceId, minerModel: miner }),
    spaceId,
    miner,
    owner,
    "monthlyAmount",
  );
  if (bill === null) return unchanged;

  const config = await prisma.paybackConfig.findFirst({
    where: { profileType: profile },
  });
  if (!config) return unchanged;

  const pro = miner === "S21PRO";
  const hashrate = {
    STOCK: Number(
      pro ? config.s21proHashrateStockOs : config.s21xpHashrateStockOs,
    ),
    CUSTOM: Number(
      pro ? config.s21proHashrateLuxos : config.s21xpHashrateLuxos,
    ),
  };
  const commission = {
    STOCK: Number(config.poolCommissionStockOs),
    CUSTOM: Number(config.poolCommissionLuxos),
  };
  return (stored, hashprice, os) =>
    breakevenAtBill(stored, hashprice, bill, hashrate[os], commission[os]);
};
